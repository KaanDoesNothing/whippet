/**
 * Serves the blog API example for tests on a free port, the way `whippet dev` builds it (`createApp`).
 */
import { join } from "node:path";
import { createApp } from "whippet-lang/app";
import { loadConfig } from "whippet-lang/config";
import { clearPosts } from "../app/db";

// The config reads the secret from the environment, as a deployed app would.
Bun.env.WHIPPET_SECRET ??= "test-only-secret-of-at-least-32-bytes";

const root = join(import.meta.dir, "..");

/** The running example. */
export interface BlogServer {
  readonly url: string;
  /** Empties the posts table between tests. */
  reset(): void;
  stop(): Promise<void>;
}

/**
 * Starts the example.
 *
 * @example
 * ```ts
 * const server = await startBlog();
 * await fetch(`${server.url}api/posts`);
 * ```
 */
export async function startBlog(): Promise<BlogServer> {
  const app = await createApp(await loadConfig(root), { root, dev: true });
  app.listen({ port: 0, hostname: "127.0.0.1" });
  return {
    url: `http://127.0.0.1:${String(app.server?.port ?? 0)}/`,
    reset: clearPosts,
    async stop() {
      await app.stop(true);
    },
  };
}
