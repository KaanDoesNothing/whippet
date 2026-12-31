/**
 * Shells of an SPA build in the browser (decision 0508). A static host answers a URL it has no file for with
 * `200.html` (or `404.html`), which carries the table of page patterns and their shells. Navigation then loads the
 * shell of the matching pattern instead, keeps the visitor's URL, and writes the URL's parameters into the shell's
 * captured values (`params.id` in `data-w-cap`), where the page's browser code, such as a `fetch` URL, reads them.
 *
 * A chunk of the navigation script (decision 0647), loaded only by pages that carry the table.
 */

/** A page pattern (`/posts/:id`) and the URL of its shell (`/posts/[id]`). */
export interface SpaRoute {
  readonly pattern: string;
  readonly shell: string;
}

/** The id of the JSON tag with the table; the same as `SPA_ROUTES_ID` on the server, repeated to stay small. */
const ID = "whippet-spa";

/**
 * The shell table of a page, or an empty list when it has none.
 *
 * @example
 * ```ts
 * spaRoutes(document); // [{ pattern: "/posts/:id", shell: "/posts/[id]" }]
 * ```
 */
export function spaRoutes(page: Document): SpaRoute[] {
  try {
    const parsed: unknown = JSON.parse(page.getElementById(ID)?.textContent ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SpaRoute =>
        typeof item === "object" &&
        item !== null &&
        typeof Reflect.get(item, "pattern") === "string" &&
        typeof Reflect.get(item, "shell") === "string",
    );
  } catch {
    return [];
  }
}

/**
 * The shell for `pathname` and its parameters, or `null` when no pattern matches. A `*` takes the rest of the path.
 *
 * @example
 * ```ts
 * matchShell([{ pattern: "/posts/:id", shell: "/posts/[id]" }], "/posts/42");
 * // { shell: "/posts/[id]", params: { id: "42" } }
 * ```
 */
export function matchShell(
  routes: readonly SpaRoute[],
  pathname: string,
): { readonly shell: string; readonly params: Readonly<Record<string, string>> } | null {
  const path = pathname.split("/").filter(Boolean);
  for (const route of routes) {
    const pattern = route.pattern.split("/").filter(Boolean);
    const params: Record<string, string> = {};
    let matched = true;
    for (let i = 0; i < pattern.length && matched; i += 1) {
      const part = pattern[i] ?? "";
      if (part === "*") {
        params["*"] = path.slice(i).map(decodeURIComponent).join("/");
        return { shell: route.shell, params };
      }
      const value = path[i];
      if (value === undefined) matched = false;
      else if (part.startsWith(":")) params[part.slice(1)] = decodeURIComponent(value);
      else if (part !== value) matched = false;
    }
    if (matched && path.length === pattern.length) return { shell: route.shell, params };
  }
  return null;
}

/**
 * Writes `params` into a shell's captured values: each `params.<name>` the server captured as its placeholder
 * `[name]` (`[...]` for a catch-all) gets the URL's value.
 *
 * @example
 * ```ts
 * fillParams(shell, { id: "42" });
 * ```
 */
export function fillParams(shell: Document, params: Readonly<Record<string, string>>): void {
  for (const element of shell.querySelectorAll("[data-w-cap]")) {
    let values: unknown;
    try {
      values = JSON.parse(element.getAttribute("data-w-cap") ?? "");
    } catch {
      continue;
    }
    if (typeof values !== "object" || values === null) continue;
    let changed = false;
    for (const [key, value] of Object.entries(values)) {
      if (!key.startsWith("params.") || typeof value !== "string") continue;
      const name = key.slice("params.".length);
      const actual = value === "[...]" ? params["*"] : value === `[${name}]` ? params[name] : undefined;
      if (actual === undefined) continue;
      Reflect.set(values, key, actual);
      changed = true;
    }
    if (changed) element.setAttribute("data-w-cap", JSON.stringify(values));
  }
}
