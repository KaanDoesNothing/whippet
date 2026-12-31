/* eslint-disable @typescript-eslint/require-await -- stand-ins for compiled code, whose methods are async whether or not they await. */
/**
 * The server side of the app helpers (decisions 0530 to 0537): a polling component's root, refreshes it may ask
 * for, the helpers script in the head, and `refresh every` and `pending(action, ...args)` in the compiler.
 */
import { describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { compile } from "../../src/compiler";
import { parse } from "../../src/compiler/parser";
import { whippet } from "../../src/elysia";
import { wrapLive } from "../../src/live/render";
import { component, head, type LiveDefinition } from "../../src/server/runtime";
import { bundleHelpers, createHelpersAsset, sourceUsesHelpers, usesHelpers } from "../../src/client/helpers/asset";

const SECRET = "h".repeat(32);
let loads = 0;

const tickerLive: LiveDefinition = {
  state: {},
  bindings: [],
  async init() {
    return {};
  },
  async guard() {
    // Everyone may see the ticker.
  },
  async load() {
    loads += 1;
    return { loads };
  },
  poll: 30,
  actions: Object.create(null) as LiveDefinition["actions"],
  async render(env) {
    return `<p>${String(env.loads.loads)}</p>`;
  },
};

const Ticker = component<object>({
  name: "Ticker",
  id: "test/helpers/Ticker",
  render: () => Promise.reject(new Error("never called for a live component")),
  live: tickerLive,
});

function app(body: string) {
  const Page = component<object>({
    name: "Page",
    id: "test/helpers/Page",
    render: async (_props, ctx) =>
      `<html><head>${head()}</head><body>${await Ticker.render({}, { context: ctx.context })}${body}</body></html>`,
  });
  return new Elysia().use(whippet({ secret: SECRET, production: false })).get("/", ({ render }) => render(Page, {}));
}

const post = (server: ReturnType<typeof app>, body: unknown) =>
  server.handle(
    new Request("http://localhost/_whippet", {
      method: "POST",
      headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
      body: JSON.stringify(body),
    }),
  );

describe("a polling component", () => {
  test("carries its interval, gets the helpers script, and may be refreshed", async () => {
    const server = app("");
    const html = await (await server.handle(new Request("http://localhost/"))).text();
    expect(html).toContain(' data-w-poll="30"');
    const url = /<script type="module" src="(\/_whippet\/helpers\/[^"]+)"><\/script>/.exec(html)?.[1] ?? "";
    expect(url).toMatch(/^\/_whippet\/helpers\/[0-9a-f]{16}\.js$/);
    expect(html).not.toContain("whippet-helpers");
    const script = await server.handle(new Request(`http://localhost${url}`));
    expect(script.status).toBe(200);
    expect(script.headers.get("content-type")).toContain("javascript");
    const snapshot = /data-whippet="([^"]+)"/.exec(html)?.[1] ?? "";
    const before = loads;
    const response = await post(server, { snapshot, bindings: {}, refresh: true });
    expect(response.status).toBe(200);
    expect(loads).toBe(before + 1);
  });

  test("wrapLive writes no data-w-poll without an interval", () => {
    expect(wrapLive("a/B", "s", "<p></p>")).not.toContain("data-w-poll");
    expect(wrapLive("a/B", "s", "<p></p>", null, 5)).toContain(' data-w-poll="5"');
  });
});

describe("the helpers asset", () => {
  test("knows which pages use a helper", () => {
    expect(usesHelpers('<form data-autosave="contact">')).toBe(true);
    expect(usesHelpers("<button data-load-more>")).toBe(true);
    expect(usesHelpers("<p data-offline hidden>")).toBe(true);
    expect(usesHelpers('<div data-w-poll="3">')).toBe(true);
    expect(
      usesHelpers('data-w-on="[{&quot;event&quot;:&quot;click&quot;,&quot;modifiers&quot;:[&quot;undo&quot;]}]"'),
    ).toBe(true);
    expect(usesHelpers("&quot;queue&quot;")).toBe(true);
    expect(usesHelpers("<p>data-autosave is a word here</p>")).toBe(false);
  });

  test("links the script only on pages that use a helper", async () => {
    const asset = createHelpersAsset({ root: import.meta.dir, production: true, path: "/_w" });
    expect(await asset.head("<p></p>")).toBe("");
    expect(await asset.head('<form data-autosave="x">')).toMatch(
      /^<script type="module" src="\/_w\/helpers\/[0-9a-f]{16}\.js"><\/script>$/,
    );
  });

  test("finds helpers in template sources, for the build", () => {
    expect(sourceUsesHelpers('form(data-autosave="contact")')).toBe(true);
    expect(sourceUsesHelpers("button(on:click.undo={remove(1)})")).toBe(true);
    expect(sourceUsesHelpers("form(on:submit.prevent.queue={add()})")).toBe(true);
    expect(sourceUsesHelpers("@server\n  refresh every 30s\n")).toBe(true);
    expect(sourceUsesHelpers("p(data-offline hidden) Offline")).toBe(true);
    expect(sourceUsesHelpers("p {queueLength} {data.undone}")).toBe(false);
  });

  test("serves only its own file, for GET and HEAD", async () => {
    const asset = createHelpersAsset({ root: import.meta.dir, production: false, path: "/_w" });
    const url = /src="([^"]+)"/.exec(await asset.head("<p data-offline>"))?.[1] ?? "";
    expect((await asset.serve(new Request(`http://x${url}`)))?.status).toBe(200);
    expect((await asset.serve(new Request(`http://x${url}`, { method: "HEAD" })))?.status).toBe(200);
    expect(await asset.serve(new Request(`http://x${url}`, { method: "POST" }))).toBeNull();
    expect(await asset.serve(new Request("http://x/_w/helpers/0000000000000000.js"))).toBeNull();
    expect(await asset.serve(new Request("http://x/elsewhere.js"))).toBeNull();
  });

  test("bundles to one small module without the live runtime", async () => {
    const code = await bundleHelpers();
    expect(code).toContain("whippet:draft:");
    expect(code).not.toContain("data-w-pending");
    expect(Bun.gzipSync(code).length).toBeLessThan(8000);
  });
});

const SERVER = "@server\n  state n = 0\n";

function problems(source: string): string[] {
  return parse(source, "T.whip").diagnostics.map((d) => `${d.code} ${d.message}`);
}

describe("refresh every", () => {
  test("reads seconds, minutes and hours", () => {
    for (const [text, seconds] of [
      ["30", 30],
      ["30s", 30],
      ["5m", 300],
      ["1h", 3600],
    ] as const) {
      const { file, diagnostics } = parse(`@server\n  refresh every ${text}\n`, "T.whip");
      expect(diagnostics).toEqual([]);
      expect(file.server?.declarations[0]).toMatchObject({ kind: "Refresh", seconds });
    }
  });

  test("refuses a missing or bad interval with WHIP2008", () => {
    expect(problems("@server\n  refresh\n")).toEqual(["WHIP2008 `refresh` needs `every` and an interval."]);
    expect(problems("@server\n  refresh every\n")).toEqual(["WHIP2008 `refresh` needs `every` and an interval."]);
    expect(problems("@server\n  refresh often\n")).toEqual(["WHIP2008 `refresh` needs `every` and an interval."]);
    expect(problems("@server\n  refresh every 1.5s\n")).toEqual(["WHIP2008 `1.5s` is not an interval."]);
    expect(problems("@server\n  refresh every 0s\n")).toEqual([
      "WHIP2008 A refresh interval must be at least one second.",
    ]);
    expect(problems("@server\n  refresh every 25h\n")).toEqual([
      "WHIP2008 A refresh interval can be at most one day (`24h`).",
    ]);
  });

  test("suggests refresh for a misspelled keyword", () => {
    const { diagnostics } = parse("@server\n  refrsh every 3s\n", "T.whip");
    expect(diagnostics[0]?.suggestion ?? "").toContain("refresh");
  });

  test("compiles to the definition's poll, once per component", () => {
    const { code, diagnostics } = compile(`${SERVER}  refresh every 2m\n\np {n}\n`, { filename: "T.whip", id: "T" });
    expect(diagnostics).toEqual([]);
    expect(code).toContain("poll: 120,");
    const twice = compile(`${SERVER}  refresh every 2m\n  refresh every 3s\n\np {n}\n`, {
      filename: "T.whip",
      id: "T",
    });
    expect(twice.diagnostics.map((d) => d.message)).toEqual(["A component has one `refresh` line."]);
    expect(compile(`${SERVER}\np {n}\n`, { filename: "T.whip", id: "T" }).code).not.toContain("poll:");
  });
});

describe("pending with arguments", () => {
  const LIVE =
    "@server\n  state items = [{ id: 1, done: false }]\n  action toggle(id: t.Integer())\n    items = items\n\n";

  test("compiles to a call check with captured arguments, false on the server", () => {
    const { code, client, diagnostics } = compile(
      `${LIVE}@for item in items key item.id\n  input(type="checkbox" checked={pending(toggle, item.id) ? !item.done : item.done})\n`,
      { filename: "T.whip", id: "T" },
    );
    expect(diagnostics).toEqual([]);
    expect(client).toContain(
      '$$s.pending("toggle", [$$s.cap("item.id")]) ? !$$s.cap("item.done") : $$s.cap("item.done")',
    );
    expect(code).toContain('$w.attr("checked", (false ? !item.done : item.done))');
  });

  test("as a whole attribute value it is browser code, not the data-w-pending form", () => {
    const { code, diagnostics } = compile(
      `${LIVE}@for item in items key item.id\n  button(disabled={pending(toggle, item.id)}) x\n`,
      {
        filename: "T.whip",
        id: "T",
      },
    );
    expect(diagnostics).toEqual([]);
    expect(code).not.toContain("data-w-pending");
    expect(code).toContain("data-w-attr");
  });

  test("the first argument must still be an action", () => {
    const { diagnostics } = compile(`${LIVE}button(disabled={pending(nope, 1) || false}) x\n`, {
      filename: "T.whip",
      id: "T",
    });
    expect(diagnostics.map((d) => d.code)).toEqual(["WHIP3012"]);
  });
});
