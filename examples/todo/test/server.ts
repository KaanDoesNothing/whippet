/**
 * Serves the todo example for browser tests on a free port, the way `whippet dev` builds it (`createApp`). The
 * app behind the port can be swapped, which is how a test deploys a new build under an open page.
 */
import { join } from "node:path";
import { createApp } from "whippet-lang/app";
import { loadConfig } from "whippet-lang/config";

// The config reads the secret from the environment, as a deployed app would.
Bun.env.WHIPPET_SECRET ??= "test-only-secret-of-at-least-32-bytes";

const root = join(import.meta.dir, "..");

interface App {
  handle(request: Request): Promise<Response>;
}

/** The running example and a way to replace it. */
export interface TodoServer {
  readonly url: string;
  /** Replaces the app behind the port with a fresh one built with `buildId`, as a deploy would. */
  deploy(buildId: string): Promise<void>;
  stop(): Promise<void>;
}

async function build(buildId: string): Promise<App> {
  const config = await loadConfig(root);
  return createApp({ ...config, live: { ...config.live, buildId } }, { root, dev: true });
}

/**
 * Starts the todo example.
 *
 * @example
 * ```ts
 * const server = await startTodo();
 * await page.goto(server.url);
 * ```
 */
export async function startTodo(): Promise<TodoServer> {
  let app = await build("first");
  const server = Bun.serve({ port: 0, fetch: (request) => app.handle(request) });
  return {
    url: `http://127.0.0.1:${String(server.port)}/`,
    async deploy(buildId) {
      app = await build(buildId);
    },
    stop: () => server.stop(true),
  };
}
