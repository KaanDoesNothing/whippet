/**
 * Serves prerendered pages in `whippet start` (decision 0165): `/docs/intro` is answered with
 * `public/docs/intro/index.html` when `whippet build` wrote one, before any route runs. Requests with a query
 * string go to the app, because a page may read its query.
 */
import { realpathSync } from "node:fs";
import { stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { safeSegments } from "../router/static";
import { fileResponse, type FileOptions } from "../server/cache";

/**
 * The file a prerendered page of `pathname` is written to, relative to the output folder's `public/`, or `null`
 * for a path that cannot name one.
 *
 * @example
 * ```ts
 * prerenderedPath("/"); // ["index.html"]
 * prerenderedPath("/docs/intro/"); // ["docs", "intro", "index.html"]
 * ```
 */
export function prerenderedPath(pathname: string): string[] | null {
  if (pathname === "/") return ["index.html"];
  const trimmed = pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  const segments = safeSegments(trimmed);
  return segments === null ? null : [...segments, "index.html"];
}

/**
 * Answers `GET` and `HEAD` requests without a query string from prerendered pages in `dir`; `null` otherwise.
 * Responses carry an `ETag` and `Last-Modified`, use the precompressed variants `whippet build` wrote, and are
 * `Cache-Control: no-cache` unless `options` says otherwise.
 *
 * @example
 * ```ts
 * const serve = prerenderedFiles("/srv/site/dist/public");
 * app.onRequest(async ({ request }) => (await serve(request)) ?? undefined);
 * ```
 */
export function prerenderedFiles(
  dir: string,
  options: FileOptions = { cacheControl: "no-cache" },
): (request: Request) => Promise<Response | null> {
  const root = realpathSync(resolve(dir));
  return async (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") return null;
    const url = new URL(request.url);
    if (url.search !== "") return null;
    const segments = prerenderedPath(url.pathname);
    if (segments === null) return null;
    const file = join(root, ...segments);
    try {
      // `safeSegments` already refused `..`, separators and dot files, so the path stays inside `root`.
      if (!(await stat(file)).isFile()) return null;
    } catch {
      return null;
    }
    // `no-cache`: browsers revalidate with the ETag and get a 304 until the next build (decision 0253).
    return fileResponse(request, file, { ...options, contentType: "text/html; charset=utf-8" });
  };
}
