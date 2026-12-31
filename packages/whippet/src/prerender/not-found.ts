/**
 * `404.html` for static hosting (decision 0302). Static hosts such as GitHub Pages, Netlify or an nginx
 * `error_page` answer unknown paths with `404.html` at the site's root, so `whippet build --static` asks the built
 * app for a path no page has and writes its not-found page there.
 */
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

/** Set by `whippet build --static` for the prerender pass, which then also writes `404.html`. */
export const STATIC_ENV = "WHIPPET_STATIC";

/** A path no file route can have: a page file whose name starts with `_` is never a route (decision 0111). */
export const PROBE = "/__whippet.not-found";

/**
 * Requests a path no page answers and writes the response to `<outDir>/404.html` when it is a `404` HTML page.
 * Returns whether it wrote one: not when a catch-all page answers every path, or `404.html` already exists.
 *
 * @example
 * ```ts
 * await writeNotFoundPage((request) => app.handle(request), "/repo/site/dist/public"); // true
 * ```
 */
export async function writeNotFoundPage(
  handle: (request: Request) => Promise<Response>,
  outDir: string,
): Promise<boolean> {
  const file = join(outDir, "404.html");
  if (existsSync(file)) return false;
  const response = await handle(new Request(`http://localhost${PROBE}`));
  const type = response.headers.get("content-type") ?? "";
  if (response.status !== 404 || !type.startsWith("text/html")) return false;
  await writeFile(file, await response.text());
  return true;
}
