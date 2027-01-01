/**
 * The action endpoint (decisions 0170 and 0182). Checks every request in the brief's order: origin, body size,
 * signature, expiry, build id, identity, binding paths and schemas, action name, argument schemas, rate limit,
 * guard. Then it runs the action and the loads, renders, and signs a new snapshot.
 *
 * Each request is handled on its own: nothing is shared between two requests of one component except what the
 * snapshot carries, so concurrent requests cannot corrupt each other (the browser queues them anyway).
 */
import { isNotFound, isRedirect } from "../index";
import { listenToken } from "../realtime/listen";
import { isForbidden } from "../server/forbidden";
import { cancelledResponse, isCancellation, isCancelled } from "../server/cancel";
import { publishedBy } from "../realtime/hub";
import { traced } from "../telemetry/instrument";
import { tracingOn } from "../telemetry/tracer";
import type { ResolvedContext } from "../session/types";
import { checkArgs, findAction } from "./action";
import { applyBindings } from "./bindings";
import { readBody } from "./body";
import type { LiveConfig } from "./config";
import { createRun } from "./env";
import { findLive } from "./registry";
import { checkState, inLiveScope, issueSnapshot } from "./render";
import { decodeSnapshot, nowSeconds } from "./snapshot";

/** What the production response says for each refusal; the details go to the log with the error id. */
const GENERIC: Readonly<Record<number, string>> = {
  400: "Bad request.",
  403: "Forbidden.",
  404: "Not found.",
  413: "The request is too large.",
  422: "Invalid input.",
  429: "Too many requests.",
  500: "Something went wrong.",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

/** The page must reload: another build, an expired snapshot, or a component this server does not know. */
const reload = (): Response => json({ reload: true }, 409);

function refuse(config: LiveConfig, status: number, detail: string, error?: unknown): Response {
  if (!config.production) return json({ error: detail }, status);
  const id = crypto.randomUUID();
  config.log(error ?? new Error(`whippet action refused (${status.toString()}): ${detail}`), id);
  return json({ error: GENERIC[status] ?? GENERIC[500], id }, status);
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * Answers one action request. `crossSite` is the plugin's origin check; it runs here as well as globally,
 * because the endpoint must refuse cross-site requests even when the app turned the global check off.
 *
 * @example
 * ```ts
 * app.post("/_whippet", ({ request, whippet }) => handleAction(request, whippet, config, check), { parse: "none" });
 * ```
 */
export async function handleAction(
  request: Request,
  ctx: ResolvedContext,
  config: LiveConfig,
  crossSite: (request: Request) => Response | undefined,
): Promise<Response> {
  // Every error answers in the endpoint's JSON, the hooks' (`rateLimit`, `identity`) included (decision 0850).
  try {
    return await answer(request, ctx, config, crossSite);
  } catch (error) {
    return actionFailure(config, error, ctx);
  }
}

/**
 * The action endpoint's answer to an error raised while handling an action request: a redirect instruction,
 * `Forbidden` as a 403, `notFound()` as a 404, and anything else a 500 with the error's message in development, or
 * a generic message and the id of the log record in production. The plugin's error hook answers with it too, for
 * errors raised before the endpoint runs (the app's context, the session, its own hooks), so the browser runtime
 * always reads JSON (decision 0850).
 *
 * @example
 * ```ts
 * app.onError(({ error, request }) => (isAction(request) ? actionFailure(config, error) : undefined));
 * ```
 */
export function actionFailure(config: LiveConfig, error: unknown, ctx?: ResolvedContext): Response {
  if (isRedirect(error)) return json({ redirect: error.location });
  if (isForbidden(error)) return refuse(config, 403, error.message, error);
  if (isNotFound(error)) return refuse(config, 404, "Not found.", error);
  // The visitor left while the action ran and it stopped through `ctx.signal`: no error to log (decision 0825).
  if (isCancellation(error) && ctx !== undefined && isCancelled(ctx)) return cancelledResponse();
  if (!config.production) return json({ error: error instanceof Error ? error.message : String(error) }, 500);
  const id = crypto.randomUUID();
  config.log(error, id);
  return json({ error: GENERIC[500], id }, 500);
}

async function answer(
  request: Request,
  ctx: ResolvedContext,
  config: LiveConfig,
  crossSite: (request: Request) => Response | undefined,
): Promise<Response> {
  if (crossSite(request) !== undefined) return refuse(config, 403, "Cross-site request refused.");
  const body = await readBody(request, config.maxBody);
  if (!body.ok) {
    return body.reason === "too large"
      ? refuse(config, 413, `The request body is larger than ${config.maxBody.toString()} bytes.`)
      : refuse(config, 400, "The request body is not UTF-8.");
  }
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get("content-type") ?? "")) {
    return refuse(config, 400, "Send the action as application/json.");
  }
  const message = parse(body.text);
  if (!isRecord(message)) return refuse(config, 400, "The request body is not a JSON object.");

  const snapshot = await decodeSnapshot(await config.keys, message.snapshot);
  if (snapshot === null) return refuse(config, 400, "Invalid snapshot signature.");
  if (snapshot.x <= nowSeconds()) return reload();
  if (snapshot.b !== config.buildId) return reload();
  if (snapshot.u !== config.identity(ctx)) {
    return refuse(config, 403, "The snapshot belongs to another user or session.");
  }
  const entry = findLive(snapshot.c);
  if (entry === undefined) return reload();

  const bound = applyBindings(entry.live, snapshot.s, message.bindings);
  if (!bound.ok) return refuse(config, bound.status, bound.message);
  // A refresh (decision 0424) is an action without an action: a component that listens re-runs its guard and
  // loads and renders again, because the server published one of its topics.
  const refresh = message.refresh === true && message.action === undefined;
  const name = refresh ? "" : message.action;
  const action = refresh ? undefined : findAction(entry.live, name);
  if (!refresh && (action === undefined || typeof name !== "string")) {
    return refuse(
      config,
      400,
      `${entry.name} has no action ${typeof name === "string" ? JSON.stringify(name) : `(a ${typeof name})`}.`,
    );
  }
  // Only a component that asked for refreshes gets them: `listen` (decision 0424) or `refresh every` (0535).
  if (refresh && entry.live.topics === undefined && entry.live.poll === undefined) {
    return refuse(config, 400, `${entry.name} has no \`listen\` or \`refresh\` line, so it cannot be refreshed.`);
  }
  const given = message.args ?? [];
  if (action !== undefined && !checkArgs(action, given)) {
    return refuse(config, 422, `The arguments of ${String(name)} do not match its parameters.`);
  }
  const args: unknown[] = Array.isArray(given) ? given : [];
  if (
    config.rateLimit &&
    !(await config.rateLimit({ request, ctx, component: entry.id, action: typeof name === "string" ? name : "" }))
  ) {
    return refuse(config, 429, "Too many requests.");
  }

  const state = bound.state;
  const run = createRun(snapshot.p, state, ctx);
  let listen: string | null = null;
  // A span per action or refresh when telemetry is on (decision 0728).
  const spanName = refresh ? "live refresh" : "live action";
  const spanAttributes = { "whippet.component": entry.name, ...(refresh ? {} : { "whippet.action": String(name) }) };
  // A refresh the push stream asked for links to the span that published (decision 0764); the id is only looked up.
  const event = refresh && tracingOn() && typeof message.event === "string" ? message.event.slice(0, 64) : null;
  const published = event === null ? null : publishedBy(event);
  const html = await traced(
    spanName,
    spanAttributes,
    () =>
      inLiveScope(entry, async () => {
        await entry.live.guard(run.env);
        listen = await listenToken(config, ctx, entry, run.env);
        if (action !== undefined) {
          const result = await action.run(run.env, args);
          if (isRedirect(result)) throw result;
          run.recordResult(result);
        }
        run.setLoads(await entry.live.load(run.env));
        return entry.live.render(run.env);
      }),
    undefined,
    published === null ? [] : [published],
  );
  checkState(entry, state);
  const next = await issueSnapshot(config, ctx, { c: entry.id, i: snapshot.i, p: snapshot.p, s: state });
  // `listen` renews the root's token with the snapshot, so an active page never outlives it (decision 0422).
  const renewed = entry.live.topics === undefined ? {} : { listen };
  return json({ html, snapshot: next, events: run.events, errors: run.errors, ...renewed });
}
