/**
 * `whippet build --static --spa` (decision 0508). Every page is prerendered as a shell: its layout, head and static
 * markup, with `fetch` lines left `pending` for the browser. A page with route parameters gets one shell, rendered
 * at its pattern with each parameter written as `[name]` (`/posts/[id]`). The fallback pages (`200.html`, and
 * `404.html` for hosts that only know that one) carry the table of those patterns; smooth navigation then loads
 * the matching shell for any URL the host fell back for, and puts the URL's parameters into the shell's captured
 * values (`params.id`), where browser code reads them.
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { scanConfiguredPages } from "../router/scan";

/** The id of the JSON tag that carries the shell table. */
export const SPA_ROUTES_ID = "whippet-spa";

/** A page with parameters and the URL its shell was prerendered at. */
export interface SpaRoute {
  /** The page's route pattern, as the router writes it (`/posts/:id`, `/docs/*`). */
  readonly pattern: string;
  /** Where the shell is: the pattern with each parameter as `[name]` (`/posts/[id]`). */
  readonly shell: string;
}

/**
 * The shell URL of a route pattern: `:id` becomes `[id]`, a catch-all `*` becomes `[...]`.
 *
 * @example
 * ```ts
 * shellPath("/posts/:id"); // "/posts/[id]"
 * ```
 */
export function shellPath(pattern: string): string {
  return pattern
    .split("/")
    .map((segment) => (segment.startsWith(":") ? `[${segment.slice(1)}]` : segment === "*" ? "[...]" : segment))
    .join("/");
}

/**
 * The pages of the built app at `root` that have route parameters, with their shell URLs.
 *
 * @example
 * ```ts
 * spaRoutes(config, "/repo/site/.whippet/static"); // [{ pattern: "/posts/:id", shell: "/posts/[id]" }]
 * ```
 */
export function spaRoutes(config: unknown, root: string): SpaRoute[] {
  const table = scanConfiguredPages(config, root);
  return (table?.pages ?? [])
    .filter((page) => page.path.includes(":") || page.path.includes("*"))
    .map((page) => ({ pattern: page.path, shell: shellPath(page.path) }));
}

/**
 * The tag with the shell table, escaped like every JSON the page carries.
 *
 * @example
 * ```ts
 * spaRoutesTag([{ pattern: "/posts/:id", shell: "/posts/[id]" }]);
 * ```
 */
export function spaRoutesTag(routes: readonly SpaRoute[]): string {
  const json = JSON.stringify(routes).replace(
    /[<>&]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
  return `<script type="application/json" id="${SPA_ROUTES_ID}">${json}</script>`;
}

function withRoutes(html: string, tag: string): string {
  const end = html.lastIndexOf("</body>");
  return end === -1 ? html + tag : html.slice(0, end) + tag + html.slice(end);
}

/**
 * Writes `200.html` (from `404.html`, else `index.html`) with the shell table, and adds the table to `404.html`.
 * Returns whether it wrote the fallback.
 *
 * @example
 * ```ts
 * await writeSpaFallback("/repo/site/.whippet/static/public", routes); // true
 * ```
 */
export async function writeSpaFallback(outDir: string, routes: readonly SpaRoute[]): Promise<boolean> {
  const notFound = join(outDir, "404.html");
  const index = join(outDir, "index.html");
  const source = existsSync(notFound) ? notFound : existsSync(index) ? index : null;
  if (source === null) return false;
  const tag = spaRoutesTag(routes);
  const html = withRoutes(await readFile(source, "utf8"), tag);
  await writeFile(join(outDir, "200.html"), html);
  if (source === notFound) await writeFile(notFound, html);
  return true;
}
