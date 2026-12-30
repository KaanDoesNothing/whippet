/**
 * Compiled live components served by the real plugin: the first render, actions through the endpoint, state
 * assigned through the env, captured arguments, bindings, `pending()` and keys (decisions 0170 and 0171).
 */
import { beforeEach, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { whippet } from "../../src/elysia";
import type { Component } from "../../src/server/runtime";
import { notes, todos } from "./fixtures/store";
import { load } from "./load";

const SECRET = "x".repeat(32);

interface ActionResult {
  html?: string;
  snapshot?: string;
  events?: { name: string; detail: unknown }[];
  errors?: Record<string, string>;
  error?: string;
}

async function app(): Promise<Elysia> {
  const Todos = (await load("Todos")) as unknown as Component<{ title: string }>; // The fixture's props.
  return new Elysia()
    .use(whippet({ secret: SECRET, context: () => ({}), identity: () => "guest", production: false }))
    .get("/", ({ render }) => render(Todos, { title: "Chores" })) as unknown as Elysia; // Route types are not needed.
}

async function page(server: Elysia): Promise<string> {
  return (await server.handle(new Request("http://localhost/"))).text();
}

function snapshotOf(html: string): string {
  const match = /data-whippet="([^"]+)"/.exec(html);
  if (match?.[1] === undefined) throw new Error(`no snapshot in ${html}`);
  return match[1];
}

function stateOf(snapshot: string): Record<string, unknown> {
  const [payload = ""] = snapshot.split(".");
  // A snapshot payload is a JSON object; JSON.parse is typed `any`.
  return (JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { s: Record<string, unknown> }).s;
}

async function act(server: Elysia, body: object): Promise<ActionResult> {
  const response = await server.handle(
    new Request("http://localhost/_whippet", {
      method: "POST",
      headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
      body: JSON.stringify(body),
    }),
  );
  // The endpoint always answers with this shape.
  return (await response.json()) as ActionResult;
}

/** The `data-w-on` entries of the rendered HTML, decoded. */
function handlers(html: string): unknown[] {
  return [...html.matchAll(/data-w-on="([^"]+)"/g)].flatMap(
    (match) =>
      // The attribute holds JSON with `"` written as `&quot;`; it is always an array.
      JSON.parse((match[1] ?? "").replaceAll("&quot;", '"')) as unknown[],
  );
}

beforeEach(() => {
  todos.length = 0;
  notes.length = 0;
});

describe("a compiled live component", () => {
  test("renders with its initial state, props, loads and runtime attributes", async () => {
    todos.push({ id: 7, text: "Water plants", secret: "do-not-send" });
    const html = await page(await app());
    expect(html).toContain("<h1>Chores</h1>");
    expect(html).toContain('data-w-bind="value:draft"');
    expect(html).toContain('data-w-bind="checked:form.done"');
    expect(html).toContain('<button type="submit" data-w-pending="disabled:add">Add</button>');
    expect(html).toContain('<ul aria-busy="false" data-w-pending="aria-busy:">');
    expect(html).toContain('<li data-w-key="7">Water plants');
    expect(stateOf(snapshotOf(html))).toEqual({ draft: "", form: { name: "Chores", done: false }, page: 1 });
  });

  test("captures the exact path of each argument, never the object it is read from", async () => {
    todos.push({ id: 7, text: "Water plants", secret: "do-not-send" });
    const html = await page(await app());
    expect(handlers(html)).toEqual([
      { event: "submit", modifiers: ["prevent"], action: "add", args: [] },
      { event: "click", modifiers: [], action: "remove", args: [7] },
      { event: "click", modifiers: [], action: "next", args: [1] },
      { event: "click", modifiers: [], action: "rename", args: [] },
    ]);
    expect(html).not.toContain("do-not-send");
    expect(html).not.toContain("Water plants&quot;");
  });

  test("an action assigns state through the env and the loads run after it", async () => {
    const server = await app();
    const snapshot = snapshotOf(await page(server));
    const result = await act(server, { snapshot, bindings: { draft: " Buy milk " }, action: "add", args: [] });
    expect(result.error).toBeUndefined();
    expect(result.events).toEqual([{ name: "added", detail: { text: "Buy milk" } }]);
    expect(stateOf(result.snapshot ?? "").draft).toBe("");
    expect(result.html).toContain('<li data-w-key="1">Buy milk');
  });

  test("fail() returns errors that the template shows as errors.key", async () => {
    const server = await app();
    const snapshot = snapshotOf(await page(server));
    const result = await act(server, { snapshot, bindings: { draft: "  " }, action: "add", args: [] });
    expect(result.errors).toEqual({ draft: "Enter a task." });
    expect(result.html).toContain('<p class="error">Enter a task.</p>');
    expect(result.html).toContain('aria-invalid="true"');
  });

  test("a local that hides a state name keeps its own meaning", async () => {
    const server = await app();
    const snapshot = snapshotOf(await page(server));
    const result = await act(server, { snapshot, action: "next", args: [2] });
    expect(notes).toEqual(["200"]);
    expect(stateOf(result.snapshot ?? "").page).toBe(3);
  });

  test("shorthand and spread reads of a state go through the env", async () => {
    const server = await app();
    const snapshot = snapshotOf(await page(server));
    const result = await act(server, { snapshot, action: "rename", args: [] });
    expect(stateOf(result.snapshot ?? "").form).toEqual({ name: "CHORES", done: false });
  });

  test("argument schemas come from the compiled `t` schemas", async () => {
    const server = await app();
    const snapshot = snapshotOf(await page(server));
    const result = await act(server, { snapshot, action: "next", args: [0] });
    expect(result.error).toBeDefined();
    expect(notes).toEqual([]);
  });
});
