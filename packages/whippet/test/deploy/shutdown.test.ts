/**
 * Graceful shutdown (decision 0304), in process: SIGTERM cannot be sent to a child process on Windows (Bun's
 * `kill("SIGTERM")` terminates it), so the signal handlers are driven with `process.emit`.
 */
import { describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { DEFAULT_SHUTDOWN_TIMEOUT, shutdownTimeout, stopGracefully, stopOnSignal } from "../../src/cli/shutdown";

/** An app with a slow route, a route that never answers, and a hook that records `onStop`. */
function slowApp(stopped: string[]) {
  return new Elysia()
    .get("/slow", async () => {
      await Bun.sleep(300);
      return "done";
    })
    .get("/never", () => new Promise<string>(() => undefined))
    .get("/", () => "ok")
    .onStop(() => {
      stopped.push("stopped");
    })
    .listen({ port: 0, hostname: "127.0.0.1" });
}

describe("shutdownTimeout", () => {
  test("reads WHIPPET_SHUTDOWN_TIMEOUT in milliseconds, with a default", () => {
    expect(shutdownTimeout({})).toBe(DEFAULT_SHUTDOWN_TIMEOUT);
    expect(shutdownTimeout({ WHIPPET_SHUTDOWN_TIMEOUT: "" })).toBe(DEFAULT_SHUTDOWN_TIMEOUT);
    expect(shutdownTimeout({ WHIPPET_SHUTDOWN_TIMEOUT: "250" })).toBe(250);
    expect(() => shutdownTimeout({ WHIPPET_SHUTDOWN_TIMEOUT: "5s" })).toThrow("must be milliseconds");
  });
});

describe("stopGracefully", () => {
  test("lets a request in flight finish, then refuses new connections", async () => {
    const stopped: string[] = [];
    const app = slowApp(stopped);
    const url = app.server?.url.href ?? "";
    const slow = fetch(`${url}slow`);
    await Bun.sleep(50);
    const finished = await stopGracefully(app, 5000);
    expect(finished).toBe(true);
    const response = await slow;
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("done");
    expect(stopped).toEqual(["stopped"]);
    await expect(fetch(url)).rejects.toThrow();
  });

  test("closes what is still open after the timeout", async () => {
    const stopped: string[] = [];
    const app = slowApp(stopped);
    const url = app.server?.url.href ?? "";
    const never = fetch(`${url}never`).then(
      () => "answered",
      () => "closed",
    );
    await Bun.sleep(50);
    const start = performance.now();
    expect(await stopGracefully(app, 200)).toBe(false);
    expect(performance.now() - start).toBeLessThan(2000);
    expect(await never).toBe("closed");
    expect(stopped).toEqual(["stopped"]);
  });

  test("does nothing for an app that is not listening", async () => {
    expect(await stopGracefully(new Elysia(), 10)).toBe(true);
  });
});

describe("stopOnSignal", () => {
  test("stops on SIGTERM, exits with 0, and exits at once on a second signal", async () => {
    const stopped: string[] = [];
    const app = slowApp(stopped);
    const exits: number[] = [];
    const lines: string[] = [];
    const remove = stopOnSignal(
      app,
      1000,
      (code) => exits.push(code),
      (text) => lines.push(text),
    );
    try {
      process.emit("SIGTERM", "SIGTERM");
      process.emit("SIGINT", "SIGINT");
      expect(exits).toEqual([1]);
      await Promise.resolve();
      for (let i = 0; i < 100 && exits.length < 2; i += 1) await Bun.sleep(10);
      expect(exits).toEqual([1, 0]);
      expect(stopped).toEqual(["stopped"]);
      expect(lines[0]).toContain("SIGTERM received");
      expect(lines[1]).toBe("whippet start: stopped");
    } finally {
      remove();
    }
  });
});
