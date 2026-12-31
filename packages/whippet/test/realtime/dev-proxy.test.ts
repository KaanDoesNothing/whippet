/**
 * `whippet dev` passes streams and WebSockets to the app (decision 0428): an event stream stays open past Bun's
 * 10-second idle timeout and arrives event by event, and a WebSocket is bridged with the browser's headers.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { startDev, type DevServer } from "../../src/cli/dev";
import { removeProject, tempProject } from "../cli/helpers";

const FRAMEWORK = fileURLToPath(new URL("./fixtures/dev-framework.ts", import.meta.url));
let root = "";
let dev: DevServer;

beforeAll(async () => {
  root = tempProject({ "app/pages/index.whip": "p Hello" });
  dev = await startDev({ root, port: 0, hostname: "127.0.0.1", framework: FRAMEWORK, delay: 30, log: () => undefined });
});

afterAll(async () => {
  await dev.close();
  removeProject(root);
});

describe("whippet dev proxy", () => {
  test("streams Server-Sent Events as they come, past the idle timeout", async () => {
    const controller = new AbortController();
    const response = await fetch(`${dev.url}stream`, { method: "POST", body: "{}", signal: controller.signal });
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    const first = await reader.read();
    expect(first.value).toContain("event: first");
    let text = "";
    while (!text.includes("event: late")) {
      const next = await reader.read();
      if (next.done) break;
      text += next.value;
    }
    controller.abort();
    expect(text).toContain("event: late");
  }, 20_000);

  test("bridges WebSockets with the browser's Host, Origin and cookies, both ways, with close codes", async () => {
    const url = new URL(dev.url);
    const origin = url.origin;
    // Bun's WebSocket takes headers as an option; the DOM typing only knows protocols.
    const socket = new WebSocket(`ws://${url.host}/ws`, { headers: { origin, cookie: "s=1" } } as unknown as string[]);
    const messages: string[] = [];
    const closed = new Promise<number>((resolve) => {
      socket.addEventListener("close", (event) => {
        resolve(event.code);
      });
    });
    socket.addEventListener("message", (event) => messages.push(String(event.data)));
    // Sent before the app's socket is open: it waits and arrives in order.
    socket.addEventListener("open", () => {
      socket.send("one");
      socket.send("two");
    });
    while (messages.length < 3) await Bun.sleep(10);
    expect(JSON.parse(messages[0] ?? "{}")).toEqual({ host: url.host, origin, cookie: "s=1" });
    expect(messages.slice(1)).toEqual(["one", "two"]);
    socket.send("bye");
    expect(await closed).toBe(4001);
  });
});
