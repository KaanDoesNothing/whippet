/**
 * Serves the navigation example for browser tests on a free port, the way `whippet dev` builds it (`createApp`).
 * In front of the app: a redirect, a JSON answer, and a delay on the About page's stylesheet, so a test can see
 * whether the page shows before its stylesheet loaded. The app behind the port can be swapped for a new build.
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

/** The running example, what it was asked for, and a way to replace it. */
export interface NavigationServer {
  readonly url: string;
  /** Every request path (with query) and whether it came from navigation, in order. */
  readonly requests: { readonly path: string; readonly navigate: boolean }[];
  /** The paths (with query) of requests whose client went away before the answer ended, in order. */
  readonly aborted: string[];
  /** Replaces the app behind the port with a fresh one built with `buildId`, as a deploy would. */
  deploy(buildId: string): Promise<void>;
  stop(): Promise<void>;
}

async function build(buildId: string): Promise<App> {
  const config = await loadConfig(root);
  return createApp({ ...config, live: { ...config.live, buildId } }, { root, dev: true });
}

/**
 * Starts the navigation example.
 *
 * @example
 * ```ts
 * const server = await startNavigationExample();
 * await page.goto(server.url);
 * ```
 */
export async function startNavigationExample(): Promise<NavigationServer> {
  let app = await build("first");
  const requests: { path: string; navigate: boolean }[] = [];
  const aborted: string[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      requests.push({ path: url.pathname + url.search, navigate: request.headers.has("x-whippet-navigate") });
      // Bun aborts the request's signal when its client disconnects, also while a streamed answer is still open.
      request.signal.addEventListener("abort", () => {
        aborted.push(url.pathname + url.search);
      });
      if (url.pathname === "/old-about") return Response.redirect(new URL("/about", url), 302);
      if (url.pathname === "/data") return Response.json({ ok: true });
      if (url.pathname === "/about.css") await Bun.sleep(400);
      return app.handle(request);
    },
  });
  return {
    url: `http://127.0.0.1:${String(server.port)}/`,
    requests,
    aborted,
    async deploy(buildId) {
      app = await build(buildId);
    },
    stop: () => server.stop(true),
  };
}
