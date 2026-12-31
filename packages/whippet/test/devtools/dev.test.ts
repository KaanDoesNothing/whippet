/**
 * The DevTools panel under `whippet dev` (decisions 0440 to 0444): the real child process and framework core on a
 * temp project with a layout, a page with a `@route` load, a component and a live component.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { startDev, type DevServer } from "../../src/cli/dev";
import { DEV_SCRIPT, DEV_SCRIPT_PATH } from "../../src/cli/dev-client";
import { PANEL_SCRIPT_PATH, PANEL_STYLE_PATH, type LoggedRequest } from "../../src/devtools/server";
import type { Trace, TraceRoutes } from "../../src/devtools/trace";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { removeProject, writeFiles } from "../cli/helpers";

const FILES = {
  "app/pages/_layout.whip": "main\n  @children\n",
  "app/pages/users/[id].whip": [
    '@import Card from "../../components/Card.whip"',
    '@import Counter from "../../components/Counter.whip"',
    "@route",
    "  load user = { id: params.id, name: `User ${params.id}` }",
    "",
    "h1 {user.name}",
    "Card(title={user.name})",
    "Counter()",
    "",
  ].join("\n"),
  "app/components/Card.whip": "@props\n  title: string\n\np.card {title}\n",
  "app/components/Counter.whip": [
    "@server",
    "  state count: number = 0",
    "  action add()",
    "    count += 1",
    "",
    'button(type="button" on:click={add()}) Count {count}',
    "",
  ].join("\n"),
};

let root = "";
let dev: DevServer;
const url = (path: string) => new URL(path, dev.url).href;

beforeAll(async () => {
  Bun.env.WHIPPET_SECRET ??= "devtools-test-secret-of-at-least-32-bytes";
  // Inside the repository, so live components resolve `elysia` from its node_modules.
  root = mkdtempSync(join(import.meta.dir, ".project-"));
  writeFiles(root, FILES);
  dev = await startDev({ root, port: 0, hostname: "127.0.0.1", delay: 30, log: () => undefined });
});

afterAll(async () => {
  await dev.close();
  removeProject(root);
});

interface State {
  readonly trace: Trace | null;
  readonly routes: TraceRoutes | null;
  readonly requests: readonly LoggedRequest[];
}

// The dev server answers this shape (createDevtools in src/devtools/server.ts).
const stateOf = async (path: string): Promise<State> => (await (await fetch(url(path))).json()) as State;

const traceOf = (response: Response): string =>
  /trace;desc="([^"]+)"/.exec(response.headers.get("server-timing") ?? "")?.[1] ?? "";

describe("DevTools under whippet dev", () => {
  test("the reload script imports the panel, which is served with its stylesheet", async () => {
    expect(DEV_SCRIPT).toContain(PANEL_SCRIPT_PATH);
    expect(await (await fetch(url(DEV_SCRIPT_PATH))).text()).toBe(DEV_SCRIPT);
    const script = await fetch(url(PANEL_SCRIPT_PATH));
    expect(script.status).toBe(200);
    expect(script.headers.get("content-type")).toContain("text/javascript");
    expect(await script.text()).toContain("Whippet DevTools");
    const style = await fetch(url(PANEL_STYLE_PATH));
    expect(style.headers.get("content-type")).toContain("text/css");
  });

  test("a page carries Server-Timing, and its trace has the route, loads and component tree", async () => {
    const page = await fetch(url("/users/7"));
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("<h1>User 7</h1>");
    const timing = page.headers.get("server-timing") ?? "";
    expect(timing).toMatch(/load;dur=[\d.]+/);
    expect(timing).toMatch(/render;dur=[\d.]+/);
    const id = traceOf(page);
    expect(id).not.toBe("");

    const state = await stateOf(`/__whippet/devtools/state?trace=${id}`);
    expect(state.trace).toMatchObject({
      route: "/users/:id",
      file: "app/pages/users/[id].whip",
      layouts: ["app/pages/_layout.whip"],
      params: { id: "7" },
    });
    expect(state.trace?.loads[0]?.data).toMatchObject({ user: { id: "7", name: "User 7" } });
    const layout = state.trace?.components[0];
    expect(layout?.id).toBe("app/pages/_layout");
    const pageNode = layout?.children.find((node) => node.id === "app/pages/users/[id]");
    expect(pageNode?.children.map((node) => [node.name, node.live])).toEqual([
      ["Card", false],
      ["Counter", true],
    ]);
    expect(state.routes?.pages).toEqual([{ path: "/users/:id", file: "app/pages/users/[id].whip" }]);
    expect(state.requests.some((entry) => entry.path === "/users/7")).toBe(true);
  });

  test("actions are logged with their component and timing", async () => {
    const html = await (await fetch(url("/users/1"))).text();
    const snapshot = /data-whippet="([^"]+)"/.exec(html)?.[1] ?? "";
    const response = await fetch(url("/_whippet"), {
      method: "POST",
      headers: { "content-type": "application/json", origin: new URL(dev.url).origin },
      body: JSON.stringify({ snapshot, action: "add", args: [] }),
    });
    expect(response.status).toBe(200);
    const state = await stateOf("/__whippet/devtools/state");
    const action = state.requests.findLast((entry) => entry.kind === "action");
    expect(action?.action).toMatchObject({ component: "app/components/Counter", name: "add" });
    expect(action?.status).toBe(200);
    expect(state.trace).toBeNull();
    // The new snapshot is read from the answer's body after the browser got it.
    await Bun.sleep(50);
    expect(
      (await stateOf("/__whippet/devtools/state")).requests.findLast((entry) => entry.kind === "action")?.snapshot,
    ).toBeString();
  });

  test("refuses cross-site requests and other hosts, and opens only project files", async () => {
    const cross = await fetch(url("/__whippet/devtools/state"), { headers: { "sec-fetch-site": "cross-site" } });
    expect(cross.status).toBe(403);
    const otherOrigin = await fetch(url("/__whippet/devtools/state"), { headers: { origin: "https://evil.example" } });
    expect(otherOrigin.status).toBe(403);
    const rebinding = await fetch(url("/__whippet/devtools/state"), { headers: { host: "evil.example" } });
    expect(rebinding.status).toBe(403);
    // Opening needs an Origin: a plain form post from elsewhere or a script without one is refused.
    const noOrigin = await fetch(url("/__whippet/devtools/open"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file: "app/components/Card" }),
    });
    expect(noOrigin.status).toBe(403);
    const outside = await fetch(url("/__whippet/devtools/open"), {
      method: "POST",
      headers: { "content-type": "application/json", origin: new URL(dev.url).origin },
      body: JSON.stringify({ file: "../../etc/passwd" }),
    });
    expect(outside.status).toBe(404);
  });
});
