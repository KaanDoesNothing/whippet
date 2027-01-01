/**
 * `404.html` for static hosting (decision 0302). Static hosts such as GitHub Pages, Netlify or an nginx
 * `error_page` answer unknown paths with `404.html` at the site's root, so `whippet build --static` asks the built
 * app for a path no page has and writes its not-found page there.
 */
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/** Set by `whippet build --static` for the prerender pass, which then also writes `404.html`. */
export const STATIC_ENV = "WHIPPET_STATIC";

/** A path no file route can have: a page file whose name starts with `_` is never a route (decision 0111). */
export const PROBE = "/__whippet.not-found";

/**
 * Requests a path no page answers and writes the response to `<outDir>/404.html` when it is a `404` HTML page, and
 * the same under each language prefix in `prefixes` (decision 0926): `/fr` gives `fr/404.html`, in French, for hosts
 * that answer a missing path with the nearest `404.html` up its folders. Returns the files it wrote, relative to
 * `outDir`: none when a catch-all page answers every path; a file that already exists is kept.
 *
 * @example
 * ```ts
 * await writeNotFoundPage((request) => app.handle(request), "/repo/site/dist/public", ["/fr"]);
 * // ["404.html", "fr/404.html"]
 * ```
 */
export async function writeNotFoundPage(
  handle: (request: Request) => Promise<Response>,
  outDir: string,
  prefixes: readonly string[] = [],
): Promise<string[]> {
  const written: string[] = [];
  for (const prefix of ["", ...prefixes]) {
    const name = `${prefix.slice(1)}${prefix === "" ? "" : "/"}404.html`;
    const file = join(outDir, ...name.split("/"));
    if (existsSync(file)) continue;
    const response = await handle(new Request(`http://localhost${prefix}${PROBE}`));
    const type = response.headers.get("content-type") ?? "";
    if (response.status !== 404 || !type.startsWith("text/html")) continue;
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, await response.text());
    written.push(name);
  }
  return written;
}
