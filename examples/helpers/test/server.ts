/**
 * Serves the helpers example for browser tests on a free port, the way `whippet dev` builds it (`createApp`). The
 * server runs in a child process started in this folder, so the loader reads this example's config (`markdown.emoji`)
 * rather than the config of the folder the tests run from.
 */
import { join } from "node:path";
import { createApp } from "whippet-lang/app";
import { loadConfig } from "whippet-lang/config";

const root = join(import.meta.dir, "..");

/** The running example. */
export interface HelpersServer {
  readonly url: string;
  stop(): Promise<void>;
}

/**
 * Starts the example in this process; the loader must have been registered with this folder as its root.
 *
 * @example
 * ```ts
 * const server = await serveHelpersExample();
 * ```
 */
export async function serveHelpersExample(): Promise<HelpersServer> {
  // The config reads the secret from the environment, as a deployed app would.
  Bun.env.WHIPPET_SECRET ??= "test-only-secret-of-at-least-32-bytes";
  const config = await loadConfig(root);
  const app = await createApp(config, { root, dev: true });
  const server = Bun.serve({ port: 0, fetch: (request) => app.handle(request) });
  return { url: `http://127.0.0.1:${String(server.port)}/`, stop: () => server.stop(true) };
}

/**
 * Starts the example in a child process and resolves once it listens.
 *
 * @example
 * ```ts
 * const server = await startHelpersExample();
 * await page.goto(server.url);
 * ```
 */
export async function startHelpersExample(): Promise<HelpersServer> {
  const child = Bun.spawn([process.execPath, join(import.meta.dir, "serve.ts")], {
    cwd: root,
    stdout: "pipe",
    stderr: "inherit",
  });
  const reader = child.stdout.getReader();
  let output = "";
  while (!output.includes("\n")) {
    const { value, done } = await reader.read();
    if (done) throw new Error(`The helpers example did not start: ${output}`);
    output += new TextDecoder().decode(value);
  }
  reader.releaseLock();
  return {
    url: output.trim(),
    stop: async () => {
      child.kill();
      await child.exited;
    },
  };
}
