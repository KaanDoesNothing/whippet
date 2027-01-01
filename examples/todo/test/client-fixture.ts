/**
 * Hand-written client components for the runtime's browser tests (decisions 0260 and 0270): markup and compiled
 * modules exactly as the contract describes them, bundled and served the way the plugin does, under a strict
 * Content Security Policy. It tests the runtime on its own, so a failure here points at the runtime rather than
 * the compiler.
 *
 * The page has a header badge and an island that share a store, and inside the island a live component whose own
 * client component calls its actions.
 */
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRuntimeAsset } from "../../../packages/whippet/src/client/asset";
import { createClientAsset, type ClientSources } from "../../../packages/whippet/src/client/bundle";

/** The policy every fixture page is served with: no `unsafe-eval`, no inline script or style at all. */
export const STRICT_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'";

const ISLAND = `import { cart } from "./fixture-store";

export default {
  state: (init) => ({ ...init, last: "" }),
  stores: { cart },
  fns: [
    (s) => { s.state.open = !s.state.open; },
    (s) => s.state.open,
    (s) => s.state.count,
    (s, $event) => { s.state.count += 1; s.state.last = $event.type; },
    (s) => "Hello " + s.state.name,
    (s) => (s.state.name === "" ? null : s.state.name),
    (s) => s.state.count > 1,
    (s) => String(s.state.count * 10) + "px",
    (s) => { s.stores.cart.count += 1; },
    (s) => s.stores.cart.count,
    (s) => { s.state.dialog = true; },
    (s) => s.state.dialog,
    (s) => { s.state.dialog = false; },
    (s) => s.state.last,
  ],
};
`;

const INNER = `export default {
  fns: [
    (s) => s.call("inc", [s.cap("item.id"), s.state.note]),
    (s) => s.pending("inc"),
    (s) => s.state.note,
    (s) => typeof s.state.open,
    (s) => s.call("openDialog", []),
    (s) => s.call("closeDialog", []),
  ],
};
`;

const BADGE = `import { cart } from "./fixture-store";

export default { stores: { cart }, fns: [(s) => s.stores.cart.count] };
`;

const file = (name: string) => join(import.meta.dir, `${name}.whip`);
const sources: ClientSources = new Map([
  ["fixture/Island", { id: "fixture/Island", file: file("Island"), code: ISLAND }],
  ["fixture/Inner", { id: "fixture/Inner", file: file("Inner"), code: INNER }],
  ["fixture/Badge", { id: "fixture/Badge", file: file("Badge"), code: BADGE }],
]);

const escape = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const json = (value: unknown) => escape(JSON.stringify(value));
const on = (event: string, fn: number, modifiers: string[] = []) => `data-w-on="${json([{ event, modifiers, fn }])}"`;

/** What the live component holds. */
interface LiveState {
  count: number;
  dialog: boolean;
}

/** The live component's inner HTML: a client component of its own, with a captured value. */
function renderLive(state: LiveState): string {
  const dialog = state.dialog
    ? `<dialog data-w-modal id="live-dialog" aria-labelledby="live-dialog-title"><h2 id="live-dialog-title">Live dialog</h2>` +
      `<button id="live-close" ${on("click", 5)}>Close</button></dialog>`
    : "";
  return (
    `<div data-w-client="fixture/Inner" data-w-state="${json({ note: "" })}" data-w-cap="${json({ "item.id": 7 })}">` +
    `<p>Server count: <span id="server-count">${String(state.count)}</span></p>` +
    `<label for="note">Note</label><input id="note" data-w-bind="value:note">` +
    `<span id="note-echo" data-w-text="2"></span> <span id="leak" data-w-text="3"></span>` +
    `<button id="act" ${on("click", 0)} aria-busy="false" data-w-attr="aria-busy:1">Act</button>` +
    `<button id="live-open" ${on("click", 4)}>Open live dialog</button>${dialog}</div>`
  );
}

/** The island: everything outside the live component is client-only. */
function renderIsland(live: string, snapshot: string): string {
  const state = { open: false, count: 0, name: "", dialog: false };
  return (
    `<div data-w-client="fixture/Island" data-w-state="${json(state)}">` +
    `<button id="toggle" ${on("click", 0)} aria-controls="panel" aria-expanded="false" data-w-attr="aria-expanded:1">Toggle</button>` +
    `<div id="panel" data-w-show="1" hidden>Panel</div>` +
    `<p><span id="count" data-w-text="2">0</span> <button id="inc" ${on("click", 3)}>More</button> ` +
    `<span id="last" data-w-text="13"></span></p>` +
    `<label for="name">Name</label><input id="name" data-w-bind="value:name">` +
    `<p id="greet" data-w-text="4">Hello </p><a id="link" data-w-attr="href:5">Link</a>` +
    `<div id="cls" data-w-class="active:6"></div><div id="styled" data-w-style="width:7"></div>` +
    `<button id="cart-add" ${on("click", 8)}>Add to cart</button> <span id="cart-count" data-w-text="9">0</span>` +
    `<button id="open-dialog" ${on("click", 10)}>Open dialog</button>` +
    `<dialog id="dialog" data-w-modal data-w-show="11" hidden ${on("close", 12)} aria-labelledby="dialog-title">` +
    `<h2 id="dialog-title">Dialog</h2><label for="dialog-input">Field</label><input id="dialog-input">` +
    `<button id="dialog-close" ${on("click", 12)}>Close</button>` +
    `<form method="dialog"><button id="dialog-ok">OK</button></form></dialog>` +
    `<div data-whippet="${snapshot}" data-whippet-component="fixture-live">${live}</div></div>`
  );
}

/** One action request the endpoint received. */
export interface ClientReceived {
  readonly snapshot: string;
  readonly action: string;
  readonly args: unknown[];
  readonly bindings: Record<string, unknown>;
}

/** The client fixture server and what it saw. */
export interface ClientFixture {
  readonly url: string;
  readonly received: ClientReceived[];
  readonly script: {
    /** Milliseconds every action answer waits. */
    delay: number;
    /** Milliseconds the runtime script waits, to look at the page before it runs. */
    runtimeDelay: number;
  };
  reset(): void;
  stop(): Promise<void>;
}

/**
 * Starts the client fixture on a free port.
 *
 * @example
 * ```ts
 * const fixture = startClientFixture();
 * await page.goto(fixture.url);
 * ```
 */
export function startClientFixture(): ClientFixture {
  const runtime = createRuntimeAsset({ root: tmpdir(), production: false, path: "/_whippet" });
  const client = createClientAsset({
    root: tmpdir(),
    production: false,
    path: "/_whippet",
    runtime: runtime.url,
    sources,
  });
  const roots = [{ id: "fixture/Badge" }, { id: "fixture/Island" }, { id: "fixture/Inner" }];
  let state: LiveState = { count: 0, dialog: false };
  let version = 0;
  const received: ClientReceived[] = [];
  const html = { "content-type": "text/html; charset=utf-8", "content-security-policy": STRICT_CSP };

  const page = async () =>
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Client fixture</title>` +
    `${runtime.stylesheet()}${await runtime.script()}${await client.script(roots)}</head><body>` +
    `<header data-w-client="fixture/Badge"><p>Cart: <span id="badge" data-w-text="0">0</span></p></header>` +
    `<main><h1>Client fixture</h1>${renderIsland(renderLive(state), `snap-${String(version)}`)}</main></body></html>`;

  const script = { delay: 0, runtimeDelay: 0 };
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/") return new Response(await page(), { headers: html });
      if (pathname.startsWith("/_whippet/runtime/") && pathname.endsWith(".js") && script.runtimeDelay > 0) {
        await Bun.sleep(script.runtimeDelay);
      }
      const asset = (await runtime.serve(request)) ?? (await client.serve(request));
      if (asset !== null) return asset;
      if (pathname === "/_whippet" && request.method === "POST") {
        // The fixture trusts its own tests; the real endpoint checks every field (decision 0182).
        const body = (await request.json()) as ClientReceived;
        received.push(body);
        if (script.delay > 0) await Bun.sleep(script.delay);
        if (body.action === "inc") state.count += 1;
        if (body.action === "openDialog") state.dialog = true;
        if (body.action === "closeDialog") state.dialog = false;
        version += 1;
        return Response.json({ html: renderLive(state), snapshot: `snap-${String(version)}`, events: [], errors: {} });
      }
      return new Response("Not found", { status: 404 });
    },
  });
  return {
    url: `http://127.0.0.1:${String(server.port)}/`,
    received,
    script,
    reset() {
      state = { count: 0, dialog: false };
      version = 0;
      received.length = 0;
      script.delay = 0;
      script.runtimeDelay = 0;
    },
    stop: () => server.stop(true),
  };
}
