/**
 * A hand-written live component for the runtime's browser tests: markup exactly as decision 0170 describes it,
 * served with the real runtime bundle, and a scripted action endpoint the tests control. It tests the browser
 * runtime on its own, so a failure here points at the runtime rather than the compiler or the server.
 */
import { tmpdir } from "node:os";
import { createRuntimeAsset } from "../../../packages/whippet/src/client/asset";

/** What the fake component holds; the endpoint applies bindings and actions to it. */
export interface FixtureState {
  draft: string;
  query: string;
  count: number;
  items: string[];
  agree: boolean;
}

/** One request the endpoint received, as the runtime sent it. */
export interface Received {
  readonly snapshot: string;
  readonly bindings: Record<string, unknown>;
  readonly action: string;
  readonly args: unknown[];
}

const escape = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const on = (handlers: object[]) => `data-w-on="${escape(JSON.stringify(handlers))}"`;
const handler = (event: string, action: string, modifiers: string[] = [], args: unknown[] = []) => ({
  event,
  modifiers,
  action,
  args,
});

/** The component's inner HTML for a state, like a compiled template would write it. */
export function renderFixture(state: FixtureState): string {
  const items = state.items.map((item, index) => `<li data-w-key="${String(index)}">${escape(item)}</li>`).join("");
  const results = ["ada", "grace", "alan", "barbara"].filter((name) => name.includes(state.query));
  return (
    `<form ${on([handler("submit", "add", ["prevent"])])}>` +
    `<label for="draft">Task</label>` +
    `<input id="draft" name="draft" value="${escape(state.draft)}" data-w-bind="value:draft">` +
    `<button id="add" aria-busy="false" data-w-pending="disabled:add;aria-busy:">Add</button></form>` +
    `<ul id="items">${items}</ul>` +
    `<label for="query">Search</label>` +
    `<input id="query" type="search" value="${escape(state.query)}" data-w-bind="value:query" ` +
    `${on([handler("input", "search", ["debounce.50ms"])])}>` +
    `<ul id="results">${results.map((name) => `<li>${name}</li>`).join("")}</ul>` +
    `<p id="count">${String(state.count)}</p>` +
    `<button id="inc" ${on([handler("click", "inc")])}>Add one</button>` +
    `<button id="once" ${on([handler("click", "inc", ["once"])])}>Once</button>` +
    `<div id="outer" ${on([handler("click", "outer")])}><button id="stop" ${on([handler("click", "inc", ["stop"])])}>` +
    `Stop</button><button id="plain">Plain</button></div>` +
    `<div id="self" ${on([handler("click", "inc", ["self"])])}><span id="inner">inner</span></div>` +
    `<input id="key" ${on([handler("keydown", "inc", ["enter"])])} aria-label="Key">` +
    `<label><input id="agree" type="checkbox"${state.agree ? " checked" : ""} data-w-bind="checked:agree"> Agree</label>` +
    `<button id="save" ${on([handler("click", "save", [], [7])])}>Save</button>` +
    `<span id="saved" ${on([handler("saved", "inc", ["window"])])}></span>` +
    `<div id="scroller" style="height:40px;overflow:auto"><div style="height:400px">tall</div></div>`
  );
}

/** How the endpoint answers the next requests, set by a test. */
export interface Script {
  /** Milliseconds every answer waits. */
  delay: number;
  /** Replaces the normal answer for one request; return `null` to answer normally. */
  override: ((request: Received) => Response | null) | null;
}

/** The fixture server and what it saw. */
export interface Fixture {
  readonly url: string;
  readonly received: Received[];
  readonly script: Script;
  /** The most requests that were in flight at the same time. */
  readonly maxInFlight: () => number;
  reset(): void;
  stop(): Promise<void>;
}

const initial = (): FixtureState => ({ draft: "", query: "", count: 0, items: [], agree: false });

/**
 * Starts the fixture on a free port.
 *
 * @example
 * ```ts
 * const fixture = await startFixture();
 * await page.goto(fixture.url);
 * ```
 */
export function startFixture(): Fixture {
  const runtime = createRuntimeAsset({ root: tmpdir(), production: false, path: "/_whippet" });
  const script: Script = { delay: 0, override: null };
  let state = initial();
  let version = 0;
  const received: Received[] = [];
  let inFlight = 0;
  let maxInFlight = 0;

  const page = async () =>
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Runtime fixture</title>` +
    `${await runtime.script()}</head><body><main><h1>Fixture</h1>` +
    `<div data-whippet="snap-${String(version)}" data-whippet-component="fixture" style="display:contents">` +
    `${renderFixture(state)}</div></main></body></html>`;

  const act = (request: Received): Response => {
    const bindings = request.bindings;
    if (typeof bindings.draft === "string") state.draft = bindings.draft;
    if (typeof bindings.query === "string") state.query = bindings.query;
    if (typeof bindings.agree === "boolean") state.agree = bindings.agree;
    const events: { name: string; detail: unknown }[] = [];
    if (request.action === "add") {
      if (state.draft.trim() !== "") state.items.push(state.draft.trim());
      state.draft = "";
    } else if (request.action === "inc") state.count += 1;
    else if (request.action === "save") events.push({ name: "saved", detail: { id: request.args[0] } });
    version += 1;
    return Response.json({ html: renderFixture(state), snapshot: `snap-${String(version)}`, events, errors: {} });
  };

  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/") return new Response(await page(), { headers: { "content-type": "text/html" } });
      if (pathname === "/done")
        return new Response("<!doctype html><title>Done</title><h1>Done</h1>", {
          headers: { "content-type": "text/html" },
        });
      const asset = await runtime.serve(request);
      if (asset !== null) return asset;
      if (pathname === "/_whippet" && request.method === "POST") {
        // The fixture trusts its own tests; the real endpoint checks every field (decision 0182).
        const body = (await request.json()) as Received;
        received.push(body);
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        try {
          if (script.delay > 0) await Bun.sleep(script.delay);
          return script.override?.(body) ?? act(body);
        } finally {
          inFlight -= 1;
        }
      }
      return new Response("Not found", { status: 404 });
    },
  });

  return {
    url: `http://127.0.0.1:${String(server.port)}/`,
    received,
    script,
    maxInFlight: () => maxInFlight,
    reset() {
      state = initial();
      version = 0;
      received.length = 0;
      maxInFlight = 0;
      script.delay = 0;
      script.override = null;
    },
    stop: () => server.stop(true),
  };
}
