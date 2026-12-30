/**
 * The action endpoint (decisions 0170 and 0182). Checks every request in the brief's order: origin, body size,
 * signature, expiry, build id, identity, binding paths and schemas, action name, argument schemas, rate limit,
 * guard. Then it runs the action and the loads, renders, and signs a new snapshot.
 *
 * Each request is handled on its own: nothing is shared between two requests of one component except what the
 * snapshot carries, so concurrent requests cannot corrupt each other (the browser queues them anyway).
 */
import { isNotFound, isRedirect } from "../index";
import { isForbidden } from "../server/forbidden";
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
  const name = message.action;
  const action = findAction(entry.live, name);
  if (action === undefined || typeof name !== "string") {
    return refuse(
      config,
      400,
      `${entry.name} has no action ${typeof name === "string" ? JSON.stringify(name) : `(a ${typeof name})`}.`,
    );
  }
  const args = message.args ?? [];
  if (!checkArgs(action, args)) {
    return refuse(config, 422, `The arguments of ${name} do not match its parameters.`);
  }
  if (config.rateLimit && !(await config.rateLimit({ request, ctx, component: entry.id, action: name }))) {
    return refuse(config, 429, "Too many requests.");
  }

  const state = bound.state;
  const run = createRun(snapshot.p, state, ctx);
  try {
    const html = await inLiveScope(entry, async () => {
      await entry.live.guard(run.env);
      const result = await action.run(run.env, args);
      if (isRedirect(result)) throw result;
      run.recordResult(result);
      run.setLoads(await entry.live.load(run.env));
      return entry.live.render(run.env);
    });
    checkState(entry, state);
    const next = await issueSnapshot(config, ctx, { c: entry.id, i: snapshot.i, p: snapshot.p, s: state });
    return json({ html, snapshot: next, events: run.events, errors: run.errors });
  } catch (error) {
    if (isRedirect(error)) return json({ redirect: error.location });
    if (isForbidden(error)) return refuse(config, 403, error.message, error);
    if (isNotFound(error)) return refuse(config, 404, "Not found.", error);
    if (!config.production) return json({ error: error instanceof Error ? error.message : String(error) }, 500);
    const id = crypto.randomUUID();
    config.log(error, id);
    return json({ error: GENERIC[500], id }, 500);
  }
}
