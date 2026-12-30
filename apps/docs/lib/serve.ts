/**
 * Serves the built site from `dist/public` the way a static host would: `/reference/elements` is
 * `reference/elements/index.html`, as `whippet build --prerender` writes it (decision 0165). Used by the
 * accessibility check.
 */
import { join, normalize } from "node:path";

/** `/reference/elements` -> `<root>/reference/elements/index.html`; files with an extension are served as they are. */
export function fileFor(root: string, pathname: string): string | null {
  const clean = normalize(decodeURIComponent(pathname)).replaceAll("\\", "/");
  if (clean.includes("..")) return null;
  if (/\.[a-z0-9]+$/i.test(clean)) return join(root, clean);
  return join(root, clean.replace(/\/$/, ""), "index.html");
}

/**
 * Starts a static server for `root`. Port 0 picks a free port.
 *
 * @example
 * const server = serveStatic(join(import.meta.dir, "dist/public"), 0);
 * console.log(server.url.href);
 */
export function serveStatic(root: string, port: number) {
  return Bun.serve({
    port,
    async fetch(request) {
      const file = fileFor(root, new URL(request.url).pathname);
      if (file && (await Bun.file(file).exists())) return new Response(Bun.file(file));
      return new Response("Not found", { status: 404 });
    },
  });
}
