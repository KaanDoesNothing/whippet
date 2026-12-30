/**
 * Serves the built site from `dist/` the way a static host would: `/reference/elements` is
 * `dist/reference/elements.html`. Shared by the dev server and the accessibility check.
 */
import { join, normalize } from "node:path";

/** `/reference/elements` -> `<dist>/reference/elements.html`; files with an extension are served as they are. */
export function fileFor(dist: string, pathname: string): string | null {
  const clean = normalize(decodeURIComponent(pathname)).replaceAll("\\", "/");
  if (clean.includes("..")) return null;
  if (clean === "/") return join(dist, "index.html");
  return join(dist, /\.[a-z0-9]+$/i.test(clean) ? clean : `${clean.replace(/\/$/, "")}.html`);
}

/**
 * Starts a static server for `dist`. Port 0 picks a free port.
 *
 * @example
 * const server = serveDist(join(import.meta.dir, "dist"), 0);
 * console.log(server.url.href);
 */
export function serveDist(dist: string, port: number) {
  return Bun.serve({
    port,
    async fetch(request) {
      const file = fileFor(dist, new URL(request.url).pathname);
      if (file && (await Bun.file(file).exists())) return new Response(Bun.file(file));
      return new Response("Not found", { status: 404 });
    },
  });
}
