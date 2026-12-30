/**
 * Which clicks and form submissions navigation takes over (decision 0011). Everything here works on plain facts
 * read from the DOM, so the rules are unit tested without a browser. Anything navigation does not take over is
 * left to the browser, which loads the page fully: the safe default.
 */

/**
 * What a link says about itself.
 *
 * @example
 * ```ts
 * const link: LinkFacts = { href: "/about", target: null, download: false, reload: false };
 * ```
 */
export interface LinkFacts {
  /** The `href` attribute as written. */
  readonly href: string | null;
  /** The `target` attribute. */
  readonly target: string | null;
  /** Whether the link has `download`. */
  readonly download: boolean;
  /** Whether the link or an ancestor has `data-reload`. */
  readonly reload: boolean;
}

/**
 * The click itself. Only a plain primary-button click navigates in place; a click with a modifier key opens a new
 * tab or window as the visitor asked.
 *
 * @example
 * ```ts
 * const click: ClickFacts = { button: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, defaultPrevented: false };
 * ```
 */
export interface ClickFacts {
  readonly button: number;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  /** Another handler (a live `on:click.prevent`, the app's own code) already handled it. */
  readonly defaultPrevented: boolean;
}

/** File extensions that are still pages; any other extension in the last path segment is a file. */
const PAGE_EXTENSIONS = new Set(["", "htm", "html", "xhtml", "php"]);

/**
 * Whether `url` is likely a page of this site rather than a file: Turbo's rule, a last path segment with a dot is
 * a file unless it ends in a page extension. A PDF or an image link then loads (or downloads) as usual.
 *
 * @example
 * ```ts
 * looksLikePage(new URL("https://a.test/docs/guide")); // true
 * looksLikePage(new URL("https://a.test/report.pdf")); // false
 * ```
 */
export function looksLikePage(url: URL): boolean {
  const last = url.pathname.slice(url.pathname.lastIndexOf("/") + 1);
  const dot = last.lastIndexOf(".");
  return dot === -1 || PAGE_EXTENSIONS.has(last.slice(dot + 1).toLowerCase());
}

/**
 * Whether two URLs are the same page and differ at most in the hash, so following one from the other only
 * scrolls.
 *
 * @example
 * ```ts
 * samePage(new URL("https://a.test/x#top"), new URL("https://a.test/x")); // true
 * ```
 */
export function samePage(a: URL, b: URL): boolean {
  return a.origin === b.origin && a.pathname === b.pathname && a.search === b.search;
}

/**
 * The URL a same-origin `http(s)` page lives at, or `null` when navigation must leave it to the browser.
 *
 * @example
 * ```ts
 * sameOriginPage("/about", "https://a.test/"); // URL https://a.test/about
 * sameOriginPage("https://b.test/", "https://a.test/"); // null
 * ```
 */
export function sameOriginPage(href: string, base: string): URL | null {
  let url: URL;
  try {
    url = new URL(href, base);
  } catch {
    return null;
  }
  const current = new URL(base);
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.origin !== current.origin) return null;
  if (!looksLikePage(url)) return null;
  return url;
}

/** A `target` that still means this window. */
const selfTarget = (target: string | null) => target === null || target === "" || target.toLowerCase() === "_self";

/**
 * The URL a click on `link` should navigate to in place, or `null` when the browser should handle it: modifier
 * keys, another button, a `target`, `download`, `data-reload`, another origin, a file, or a hash link on the same
 * page (the browser scrolls to it).
 *
 * @example
 * ```ts
 * linkTarget({ href: "/about", target: null, download: false, reload: false }, plainClick, "https://a.test/");
 * // URL https://a.test/about
 * ```
 */
export function linkTarget(link: LinkFacts, click: ClickFacts, location: string): URL | null {
  if (click.defaultPrevented || click.button !== 0) return null;
  if (click.ctrlKey || click.metaKey || click.shiftKey || click.altKey) return null;
  return prefetchTarget(link, location);
}

/**
 * The URL that may be fetched ahead for `link`, by the same rules as a click; a link to the current page with a
 * hash is never fetched.
 *
 * @example
 * ```ts
 * prefetchTarget({ href: "/about", target: null, download: false, reload: false }, "https://a.test/");
 * ```
 */
export function prefetchTarget(link: LinkFacts, location: string): URL | null {
  if (link.href === null || link.download || link.reload || !selfTarget(link.target)) return null;
  const url = sameOriginPage(link.href, location);
  if (url === null) return null;
  // `href="#section"` (or the page's own URL with a hash) scrolls; the browser does that best.
  if (url.hash !== "" && samePage(url, new URL(location))) return null;
  return url;
}

/**
 * What a form submission says about itself, with the submit button's `formmethod`, `formaction` and `formtarget`
 * already applied.
 *
 * @example
 * ```ts
 * const form: FormFacts = { method: "get", action: "/search", target: null, reload: false };
 * ```
 */
export interface FormFacts {
  /** `get`, `post` or `dialog`, lower case. */
  readonly method: string;
  /** The action as written; an empty one submits to the current page. */
  readonly action: string | null;
  readonly target: string | null;
  /** Whether the form, the submitter or an ancestor has `data-reload`. */
  readonly reload: boolean;
}

/**
 * The URL a GET form submission navigates to in place, or `null` when the browser should submit it: other
 * methods (they change data and expect a full answer), `data-reload`, a `target`, another origin, or a file field.
 * As in the browser, the fields replace the action's query string.
 *
 * @example
 * ```ts
 * formTarget({ method: "get", action: "/search", target: null, reload: false }, [["q", "cats"]], "https://a.test/");
 * // URL https://a.test/search?q=cats
 * ```
 */
export function formTarget(
  form: FormFacts,
  entries: Iterable<readonly [string, string | object]>,
  location: string,
): URL | null {
  if (form.method !== "get" || form.reload || !selfTarget(form.target)) return null;
  const action = form.action === null || form.action === "" ? location : form.action;
  const url = sameOriginPage(action, location);
  if (url === null) return null;
  const query = new URLSearchParams();
  for (const [name, value] of entries) {
    // A file in a GET form is sent as its name; rare enough to leave to the browser.
    if (typeof value !== "string") return null;
    query.append(name, value);
  }
  url.search = query.toString();
  url.hash = "";
  return url;
}
