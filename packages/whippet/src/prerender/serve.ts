/**
 * Serves prerendered pages in `whippet start` (decision 0165): `/docs/intro` is answered with
 * `public/docs/intro/index.html` when `whippet build` wrote one, before any route runs. Requests with a query
 * string go to the app, because a page may read its query.
 */
import { realpathSync } from "node:fs";
import { stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { safeSegments } from "../router/static";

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
 *
 * @example
 * ```ts
 * const serve = prerenderedFiles("/srv/site/dist/public");
 * app.onRequest(async ({ request }) => (await serve(request)) ?? undefined);
 * ```
 */
export function prerenderedFiles(dir: string): (request: Request) => Promise<Response | null> {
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
    return new Response(Bun.file(file), { headers: { "content-type": "text/html; charset=utf-8" } });
  };
}
