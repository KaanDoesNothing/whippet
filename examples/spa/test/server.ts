/**
 * Builds the SPA example for browser tests and serves the output the way a static host does (decision 0509): a
 * file for its path, `<path>/index.html` for a folder, and `200.html` for anything else, all under a strict Content
 * Security Policy whose `connect-src` allows the API. The API runs on a free port and is baked into the build
 * through `WHIPPET_PUBLIC_API_BASE`, as a deploy would set it.
 */
import { statSync } from "node:fs";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BlogApi } from "../api/server";

const root = join(import.meta.dir, "..");
const CLI = join(root, "../../packages/whippet/src/cli.ts");

/** A static host serving one build output. */
export interface StaticHost {
  readonly url: string;
  /** Request paths the host answered, in order. */
  readonly requests: string[];
  stop(): Promise<void>;
}

/**
 * Runs `whippet build` with `args` in the example and copies `dist/public` to a temporary folder, which it returns.
 *
 * @example
 * ```ts
 * const dir = await buildExample(api, ["--static", "--spa"]);
 * ```
 */
export async function buildExample(api: BlogApi, args: readonly string[]): Promise<string> {
  const child = Bun.spawn([process.execPath, CLI, "build", ...args], {
    cwd: root,
    env: { ...Bun.env, WHIPPET_SECRET: "test-only-secret-of-at-least-32-bytes", WHIPPET_PUBLIC_API_BASE: api.url },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [code, out, err] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  if (code !== 0) throw new Error(`whippet build ${args.join(" ")} failed:\n${out}\n${err}`);
  const dir = await mkdtemp(join(tmpdir(), "whippet-spa-"));
  await cp(join(root, "dist", "public"), dir, { recursive: true });
  return dir;
}

/**
 * Serves `dir` like a static host with an SPA fallback.
 *
 * @example
 * ```ts
 * const host = serveStatic(dir, api.url);
 * ```
 */
export function serveStatic(dir: string, apiOrigin: string): StaticHost {
  const requests: string[] = [];
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    `connect-src 'self' ${apiOrigin}`,
    "object-src 'none'",
    "base-uri 'self'",
  ].join("; ");
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      requests.push(url.pathname + url.search);
      const path = decodeURIComponent(url.pathname);
      const candidates = [join(dir, path), join(dir, path, "index.html"), join(dir, "200.html")];
      for (const candidate of candidates) {
        if (!candidate.startsWith(dir)) continue;
        if (statSync(candidate, { throwIfNoEntry: false })?.isFile() !== true) continue;
        return new Response(Bun.file(candidate), { headers: { "content-security-policy": policy } });
      }
      return new Response("Not found", { status: 404 });
    },
  });
  return {
    url: `http://127.0.0.1:${String(server.port)}`,
    requests,
    stop: () => server.stop(true),
  };
}

/**
 * Removes a build copy.
 *
 * @example
 * ```ts
 * await removeBuild(dir);
 * ```
 */
export function removeBuild(dir: string): Promise<void> {
  return rm(dir, { recursive: true, force: true });
}
