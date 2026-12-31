/**
 * Renders live components (decision 0180). The first render, inside a page, runs guard, init, loads and render,
 * and wraps the HTML in the root element that carries the signed snapshot. The action endpoint uses
 * {@link inLiveScope}, {@link checkState} and {@link issueSnapshot} for later renders.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { listenToken } from "../realtime/listen";
import { escape } from "../server/escape";
import { useLiveRuntime } from "../server/head";
import type { ResolvedContext } from "../session/types";
import { liveOf, type LiveConfig } from "./config";
import { createRun } from "./env";
import { assertJson, jsonCopy } from "./json";
import type { LiveComponent } from "./registry";
import { matches } from "./schema";
import { encodeSnapshot, instanceId, nowSeconds } from "./snapshot";

/** The id of the live component being rendered, so a live component inside it can be refused. */
const scope = new AsyncLocalStorage<string>();

/**
 * Runs `body` as the render of live component `id`. Throws when called inside another live component's render:
 * the outer one re-renders on every action and would create a new inner instance each time, losing its state.
 *
 * @example
 * ```ts
 * const html = await inLiveScope(entry, () => entry.live.render(env));
 * ```
 */
export function inLiveScope<T>(entry: Pick<LiveComponent, "id" | "name">, body: () => Promise<T>): Promise<T> {
  const outer = scope.getStore();
  if (outer !== undefined) {
    return Promise.reject(
      new Error(
        `Live component ${entry.name} (${entry.id}) is rendered inside live component ${outer}. A live component ` +
          `cannot contain another one: move it next to the outer one, or remove @server from one of them.`,
      ),
    );
  }
  return scope.run(`${entry.name} (${entry.id})`, body);
}

/**
 * Checks state before it is signed: JSON only, and every schema-backed value matching its schema. A failure is a
 * bug in the component (init or an action assigned a bad value), so it throws.
 *
 * @example
 * ```ts
 * checkState(entry, run.env.state);
 * ```
 */
export function checkState(entry: LiveComponent, state: Readonly<Record<string, unknown>>): void {
  assertJson(state, `${entry.name} state`);
  for (const [name, schema] of Object.entries(entry.live.state)) {
    if (schema !== null && !matches(schema, state[name])) {
      throw new TypeError(
        `${entry.name} state ${JSON.stringify(name)} is ${state[name] === undefined ? "undefined" : JSON.stringify(state[name])}, ` +
          `which does not match its schema.`,
      );
    }
  }
}

/**
 * Signs a fresh snapshot for the component's current props and state, issued now.
 *
 * @example
 * ```ts
 * const token = await issueSnapshot(config, ctx, { c: entry.id, i: snapshot.i, p: snapshot.p, s: state });
 * ```
 */
export async function issueSnapshot(
  config: LiveConfig,
  ctx: ResolvedContext,
  parts: { readonly c: string; readonly i: string; readonly p: object; readonly s: object },
): Promise<string> {
  const t = nowSeconds();
  // `p` and `s` were checked with assertJson; the Snapshot type wants records.
  const p = parts.p as Readonly<Record<string, unknown>>;
  const s = parts.s as Readonly<Record<string, unknown>>; // Same reason as `p`.
  return encodeSnapshot(await config.keys, {
    c: parts.c,
    i: parts.i,
    b: config.buildId,
    p,
    s,
    u: config.identity(ctx),
    t,
    x: t + config.expiry,
  });
}

/**
 * The root element of a live component. The runtime's stylesheet gives it `display: contents` (decision 0271), so
 * a live component styles like any other. No inline `style`, so a strict `style-src` works.
 *
 * @example
 * ```ts
 * wrapLive("views/Todos", token, "<ul>...</ul>");
 * ```
 */
export function wrapLive(
  id: string,
  snapshot: string,
  html: string,
  listen: string | null = null,
  poll?: number,
): string {
  // `data-w-listen` carries the signed topics of a component with `listen` lines (decision 0422).
  const token = listen === null ? "" : ` data-w-listen="${escape(listen)}"`;
  // `data-w-poll` asks the browser to refresh every so many seconds (decision 0535); a number, so no escaping.
  const every = poll === undefined ? "" : ` data-w-poll="${String(poll)}"`;
  return (
    `<div data-whippet="${escape(snapshot)}" data-whippet-component="${escape(id)}"${token}${every}>` + `${html}</div>`
  );
}

/**
 * The first render of a live component inside a page: guard, init, loads, render, then the signed snapshot.
 * `context` is the resolved context the plugin passes to components; outside the plugin there are no keys, so
 * it throws.
 *
 * @example
 * ```ts
 * const html = await renderLive(entry, { title: "Todos" }, $ctx.context);
 * ```
 */
export async function renderLive(entry: LiveComponent, props: unknown, context: unknown): Promise<string> {
  const config = liveOf(context);
  if (config === undefined) {
    throw new Error(
      `Live component ${entry.name} (${entry.id}) needs the whippet() plugin to render: it signs the snapshot ` +
        `with the plugin's secret. Render it through render() or a file route.`,
    );
  }
  // liveOf only finds a config on a context the plugin resolved.
  const ctx = context as ResolvedContext;
  const record: unknown = props ?? {};
  assertJson(record, `${entry.name} props`);
  // assertJson accepted it, and a component's props are always an object.
  const safeProps = jsonCopy(record as Record<string, unknown>);
  const state: Record<string, unknown> = {};
  const run = createRun(safeProps, state, ctx);
  let listen: string | null = null;
  const html = await inLiveScope(entry, async () => {
    // The guard runs first, so init never runs (and never reads data) for a visitor the guard turns away.
    await entry.live.guard(run.env);
    listen = await listenToken(config, ctx, entry, run.env);
    const initial = await entry.live.init(run.env);
    checkState(entry, initial);
    Object.assign(state, jsonCopy(initial));
    run.setLoads(await entry.live.load(run.env));
    return entry.live.render(run.env);
  });
  checkState(entry, state);
  const snapshot = await issueSnapshot(config, ctx, { c: entry.id, i: instanceId(), p: safeProps, s: state });
  // The page now needs the browser runtime: `@whippetHead` links it (decision 0192).
  useLiveRuntime();
  return wrapLive(entry.id, snapshot, html, listen, entry.live.poll);
}
