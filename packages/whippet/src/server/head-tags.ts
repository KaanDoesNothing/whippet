/**
 * The `head` option (decision 0434): `<meta>`, `<link>` and `<script src>` tags added to every page's
 * `@whippetHead`, from the config or a module's `addHead()`. Only tags that a strict Content-Security-Policy can
 * allow by origin: no inline scripts or styles, no event handler attributes, and URLs that are site paths or
 * `https:`.
 */

/**
 * A `<meta>` tag: `name` or `property` (Open Graph), and `content`.
 *
 * @example
 * ```ts
 * const meta: HeadMeta = { name: "theme-color", content: "#0f172a" };
 * ```
 */
export interface HeadMeta {
  readonly name?: string;
  readonly property?: string;
  readonly content: string;
}

/**
 * A `<link>` tag, for example a stylesheet, an icon or a preconnect hint.
 *
 * @example
 * ```ts
 * const link: HeadLink = { rel: "stylesheet", href: "/analytics.css" };
 * ```
 */
export interface HeadLink {
  readonly rel: string;
  readonly href: string;
  readonly type?: string;
  readonly media?: string;
  readonly sizes?: string;
  readonly as?: string;
  readonly hreflang?: string;
  readonly crossorigin?: "anonymous" | "use-credentials";
  readonly integrity?: string;
}

/**
 * A `<script>` loaded from a file. Inline code is not possible: it would need `'unsafe-inline'` in the
 * Content-Security-Policy.
 *
 * @example
 * ```ts
 * const script: HeadScript = { src: "/analytics.js", type: "module" };
 * ```
 */
export interface HeadScript {
  readonly src: string;
  readonly type?: "module";
  readonly defer?: boolean;
  readonly async?: boolean;
  readonly crossorigin?: "anonymous" | "use-credentials";
  readonly integrity?: string;
}

/**
 * Tags added to every page's `@whippetHead`, after the page's own description and Open Graph tags.
 *
 * @example
 * ```ts
 * defineConfig({
 *   secret: Bun.env.WHIPPET_SECRET ?? "",
 *   head: { link: [{ rel: "icon", href: "/favicon.svg", type: "image/svg+xml" }] },
 * });
 * ```
 */
export interface HeadOptions {
  /** `<meta>` tags with `name`, `property` and `content`, such as `{ name: "theme-color", content: "#111" }`. */
  readonly meta?: readonly HeadMeta[];
  /** `<link>` tags, such as `{ rel: "icon", href: "/favicon.svg" }`. */
  readonly link?: readonly HeadLink[];
  /** `<script src>` tags, such as `{ src: "/analytics.js", defer: true }`; inline scripts are refused. */
  readonly script?: readonly HeadScript[];
}

const ALLOWED: Readonly<Record<keyof HeadOptions, readonly string[]>> = {
  meta: ["name", "property", "content"],
  link: ["rel", "href", "type", "media", "sizes", "as", "hreflang", "crossorigin", "integrity"],
  script: ["src", "type", "defer", "async", "crossorigin", "integrity"],
};
const URL_KEYS = new Set(["href", "src"]);

const escapeAttribute = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

function fail(where: string, problem: string, fix: string): never {
  throw new TypeError(`whippet: head: ${where}: ${problem}. ${fix}.`);
}

/** A site path (`/x`, not `//host`) or an `https:` URL; `http:` only for localhost, as in development. */
function safeUrl(value: string): boolean {
  if (value.startsWith("/")) return !value.startsWith("//") && !value.startsWith("/\\");
  try {
    const url = new URL(value);
    return url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "localhost");
  } catch {
    return false;
  }
}

function attributes(kind: keyof HeadOptions, tag: unknown, where: string): string {
  if (typeof tag !== "object" || tag === null) fail(where, "is not an object", "Give an object of attributes");
  let out = "";
  for (const [key, value] of Object.entries(tag)) {
    if (value === undefined || value === false) continue;
    if (kind === "script" && (key === "content" || key === "children" || key === "innerHTML")) {
      fail(
        where,
        "inline code is not allowed, because the Content-Security-Policy blocks it",
        "Put the code in a file, for example under public/, and give its src",
      );
    }
    if (!ALLOWED[kind].includes(key)) {
      fail(where, `the attribute "${key}" is not allowed`, `Use only ${ALLOWED[kind].join(", ")}`);
    }
    if (value === true) {
      out += ` ${key}`;
      continue;
    }
    if (typeof value !== "string") fail(where, `${key} must be a string`, `Give ${key} as text`);
    if (URL_KEYS.has(key) && !safeUrl(value)) {
      fail(where, `${key} "${value}" is not a site path or an https: URL`, `Use a path like /file.js or an https: URL`);
    }
    out += ` ${key}="${escapeAttribute(value)}"`;
  }
  return out;
}

/**
 * Checks a `head` option and renders its tags, or `""` without one. Throws a `TypeError` naming the tag for
 * inline code, an unknown attribute or an unsafe URL, so a bad tag stops startup.
 *
 * @example
 * ```ts
 * headTags({ script: [{ src: "/analytics.js", defer: true }] }); // '<script src="/analytics.js" defer></script>'
 * ```
 */
export function headTags(head: HeadOptions | undefined): string {
  if (head === undefined) return "";
  let html = "";
  for (const [index, tag] of (head.meta ?? []).entries()) {
    const where = `meta[${String(index)}]`;
    if (typeof tag.content !== "string" || (tag.name === undefined && tag.property === undefined)) {
      fail(where, "needs content and a name or property", 'Write { name: "theme-color", content: "#000" }');
    }
    html += `<meta${attributes("meta", tag, where)}>`;
  }
  for (const [index, tag] of (head.link ?? []).entries()) {
    const where = `link[${String(index)}]`;
    if (typeof tag.rel !== "string" || typeof tag.href !== "string") {
      fail(where, "needs rel and href", 'Write { rel: "icon", href: "/favicon.svg" }');
    }
    html += `<link${attributes("link", tag, where)}>`;
  }
  for (const [index, tag] of (head.script ?? []).entries()) {
    const where = `script[${String(index)}]`;
    const attrs = attributes("script", tag, where);
    if (typeof tag.src !== "string") fail(where, "needs a src", 'Write { src: "/analytics.js" }');
    html += `<script${attrs}></script>`;
  }
  return html;
}

/**
 * Joins two `head` options, `extra` after `base`.
 *
 * @example
 * ```ts
 * mergeHead({ meta: [a] }, { meta: [b] }); // { meta: [a, b] }
 * ```
 */
export function mergeHead(base: HeadOptions | undefined, extra: HeadOptions): HeadOptions {
  return {
    meta: [...(base?.meta ?? []), ...(extra.meta ?? [])],
    link: [...(base?.link ?? []), ...(extra.link ?? [])],
    script: [...(base?.script ?? []), ...(extra.script ?? [])],
  };
}
