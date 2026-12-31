/**
 * Serves the real-time example for browser tests on a free port, the way `whippet dev` builds it (`createApp`),
 * with Elysia listening so WebSocket routes work. A second server on another port plays a hostile site.
 */
import { join } from "node:path";
import { createApp } from "whippet-lang/app";
import { loadConfig } from "whippet-lang/config";
import { clearMessages } from "../app/messages";

// The config reads the secret from the environment, as a deployed app would.
Bun.env.WHIPPET_SECRET ??= "test-only-secret-of-at-least-32-bytes";

const root = join(import.meta.dir, "..");

/** The running example and the hostile site. */
export interface RealtimeServer {
  readonly url: string;
  /** Another origin, serving an empty page, for cross-site attempts. */
  readonly evilUrl: string;
  /** Empties the chat room between tests. */
  reset(): void;
  stop(): Promise<void>;
}

/**
 * Starts the example.
 *
 * @example
 * ```ts
 * const server = await startRealtime();
 * await page.goto(server.url);
 * ```
 */
export async function startRealtime(): Promise<RealtimeServer> {
  const app = await createApp(await loadConfig(root), { root, dev: true });
  app.listen({ port: 0, hostname: "127.0.0.1" });
  const port = app.server?.port ?? 0;
  const evil = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () =>
      new Response("<!doctype html><title>Elsewhere</title><p>Another site", {
        headers: { "content-type": "text/html" },
      }),
  });
  return {
    url: `http://127.0.0.1:${String(port)}/`,
    // `localhost` rather than 127.0.0.1: another site, not just another port of the same one.
    evilUrl: `http://localhost:${String(evil.port)}/`,
    reset: clearMessages,
    async stop() {
      await evil.stop(true);
      await app.stop(true);
    },
  };
}
