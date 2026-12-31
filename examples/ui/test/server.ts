/**
 * Serves the UI gallery for browser tests on a free port, the way `whippet dev` builds it (`createApp`).
 */
import { join } from "node:path";
import { createApp } from "whippet-lang/app";
import { loadConfig } from "whippet-lang/config";

// The config reads the secret from the environment, as a deployed app would.
Bun.env.WHIPPET_SECRET ??= "test-only-secret-of-at-least-32-bytes";

const root = join(import.meta.dir, "..");

/** The running gallery. */
export interface GalleryServer {
  readonly url: string;
  stop(): Promise<void>;
}

/**
 * Starts the UI gallery.
 *
 * @example
 * ```ts
 * const server = await startGallery();
 * await page.goto(`${server.url}tabs`);
 * ```
 */
export async function startGallery(): Promise<GalleryServer> {
  const config = await loadConfig(root);
  const app = await createApp(config, { root, dev: true });
  const server = Bun.serve({ port: 0, fetch: (request) => app.handle(request) });
  return { url: `http://127.0.0.1:${String(server.port)}/`, stop: () => server.stop(true) };
}
