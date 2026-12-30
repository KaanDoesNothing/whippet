/**
 * `whippet dev` end to end: a temp project, the real child process and the fake framework core.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { DEV_EVENTS_PATH, DEV_SCRIPT, DEV_SCRIPT_PATH, DEV_SCRIPT_TAG } from "../../src/cli/dev-client";
import { startDev, type DevServer } from "../../src/cli/dev";
import { collectEvents, FAKE_FRAMEWORK, removeProject, tempProject, until, writeFiles } from "./helpers";

const PAGE = "app/pages/index.whip";
let root = "";
let dev: DevServer;
const logs: string[] = [];
const page = (accept = "text/html") => fetch(dev.url, { headers: { accept } });

beforeAll(async () => {
  root = tempProject({ [PAGE]: "p Hello" });
  dev = await startDev({
    root,
    port: 0,
    hostname: "127.0.0.1",
    framework: FAKE_FRAMEWORK,
    delay: 30,
    log: (t) => logs.push(t),
  });
});

afterAll(async () => {
  await dev.close();
  removeProject(root);
});

describe("whippet dev", () => {
  test("serves the app with the reload script in HTML pages only", async () => {
    const response = await page();
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).toBe(`<p>Hello</p>${DEV_SCRIPT_TAG}`);
    // The app sent the length of the page without the script; the proxy must not pass that on.
    expect(response.headers.get("content-length")).toBe(String(body.length));
    const json = await fetch(`${dev.url}data.json`);
    expect(await json.json()).toEqual({ dev: true });
    expect(await (await fetch(`${dev.url}fragment`, { method: "HEAD" })).text()).toBe("");
  });

  test("serves the reload script and keeps the Host header for the app", async () => {
    const script = await fetch(`${dev.url}${DEV_SCRIPT_PATH.slice(1)}`);
    expect(script.headers.get("content-type")).toContain("text/javascript");
    expect(await script.text()).toBe(DEV_SCRIPT);
    const echo = await fetch(`${dev.url}echo`, { method: "POST", body: "ping" });
    expect(await echo.text()).toBe("ping");
    expect(echo.headers.get("x-host")).toBe(new URL(dev.url).host);
  });

  test("sends a reload event after an edit and then serves the new page", async () => {
    const stream = collectEvents(`${dev.url}${DEV_EVENTS_PATH.slice(1)}`);
    try {
      await until(() => stream.events.length > 0);
      expect(stream.events[0]!.event).toBe("hello");
      writeFiles(root, { [PAGE]: "p Changed" });
      await until(() => stream.events.some((e) => e.event === "reload"), 15_000);
      expect(await (await page()).text()).toBe(`<p>Changed</p>${DEV_SCRIPT_TAG}`);
    } finally {
      stream.close();
    }
  });

  test("shows the escaped code frame while a template does not compile, and the page once fixed", async () => {
    writeFiles(root, { [PAGE]: 'p(class=) <b title="x">' });
    await dev.rebuild();
    const overlay = await page();
    expect(overlay.status).toBe(500);
    const html = await overlay.text();
    expect(html).toContain("error WHIP2004");
    expect(html).toContain("p(class=) &lt;b title=&quot;x&quot;&gt;");
    expect(html).not.toContain('<b title="x">');
    expect(html).toContain(DEV_SCRIPT_TAG);
    // Other requests still reach the last app that started.
    expect((await fetch(`${dev.url}data.json`)).status).toBe(200);
    expect((await page("*/*")).status).toBe(200);
    expect(logs.some((line) => line.includes("showing the error page"))).toBe(true);

    writeFiles(root, { [PAGE]: "p Fixed" });
    await dev.rebuild();
    expect(await (await page()).text()).toBe(`<p>Fixed</p>${DEV_SCRIPT_TAG}`);
  });

  test("shows the overlay when the app crashes, until the next change", async () => {
    await fetch(`${dev.url}exit`).catch(() => undefined);
    await until(async () => (await page()).status === 500);
    expect(await (await page()).text()).toContain("The server stopped");
    expect((await fetch(`${dev.url}data.json`)).status).toBe(500);
    await dev.rebuild();
    expect((await page()).status).toBe(200);
  });
});

describe("whippet dev, closed during a rebuild", () => {
  test("stops the app process that was starting", async () => {
    const other = tempProject({ [PAGE]: "p Other" });
    try {
      const server = await startDev({ root: other, port: 0, framework: FAKE_FRAMEWORK, log: () => undefined });
      const rebuilding = server.rebuild();
      await server.close();
      await rebuilding;
      await expect(fetch(server.url)).rejects.toThrow();
    } finally {
      removeProject(other);
    }
  });
});
