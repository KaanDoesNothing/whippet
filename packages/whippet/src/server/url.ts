/**
 * URL checks for attributes that load or navigate to a URL.
 *
 * The scheme is checked against an allow list (decision 0021), because a block list misses schemes that
 * browsers add later. A value that fails is replaced by {@link BLOCKED_URL}, which goes nowhere.
 */

/** What an unsafe URL is replaced with. `about:invalid` never loads anything. */
export const BLOCKED_URL = "about:invalid#whippet-unsafe-url";

const SAFE_SCHEMES = new Set(["http", "https", "mailto", "tel", "sms"]);

/** Attributes holding one URL. Names are lower case; HTML attribute names are case-insensitive. */
const SINGLE_URL = new Set([
  "action",
  "archive",
  "background",
  "cite",
  "classid",
  "codebase",
  "data",
  "dynsrc",
  "formaction",
  // SVG <animate> and <set> can set `href` to these values: attributeName="href" to="javascript:...".
  "from",
  "href",
  "icon",
  "longdesc",
  "lowsrc",
  "manifest",
  "poster",
  "profile",
  "src",
  "to",
  "usemap",
  "xlink:href",
]);

/** Attributes holding a list of URLs and how the list is split. */
const URL_LISTS: ReadonlyMap<string, "comma" | "space" | "semicolon"> = new Map([
  ["srcset", "comma"],
  ["imagesrcset", "comma"],
  ["ping", "space"],
  ["values", "semicolon"],
]);

// Raster images only: an SVG can carry script when opened directly.
const SAFE_DATA_IMAGE = /^data:image\/(?:png|gif|jpeg|jpg|webp|avif|bmp|x-icon);base64,[a-z0-9+/]*={0,2}$/i;
const SCHEME = /^([a-z][a-z0-9+.-]*):/i;
// eslint-disable-next-line no-control-regex -- tabs and line breaks anywhere, controls and spaces at the start.
const NEEDS_CLEANING = /[\t\n\r]|^[\u0000- ]/;

const isAsciiLetter = (code: number): boolean => (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);

/**
 * Whether a URL is safe to put in a URL attribute, judged the way a browser parses it: tabs and line breaks
 * anywhere are removed, and leading control characters and spaces are ignored. A URL without a scheme is
 * relative and therefore safe.
 *
 * @example
 * ```ts
 * isSafeUrl("/users?page=2"); // true
 * isSafeUrl(" java\tscript:alert(1)"); // false
 * ```
 */
export function isSafeUrl(url: string): boolean {
  // A first character that is printable and not a letter stays first after cleaning, and a scheme must start with a
  // letter, so such a URL (`/path`, `#id`, `?q`) is relative; `http:` and `https:` as written are safe as they stand.
  // Both answers are what the full check below gives, without its regexes (decision 0810).
  const first = url.charCodeAt(0);
  if (first > 0x20 && !isAsciiLetter(first)) return true;
  if (url.startsWith("https:") || url.startsWith("http:")) return true;
  // Most URLs have nothing to clean; testing first skips two string copies (decision 0251).
  // eslint-disable-next-line no-control-regex -- the same characters the two replaces below remove.
  const cleaned = NEEDS_CLEANING.test(url) ? url.replace(/[\t\n\r]/g, "").replace(/^[\u0000- ]+/, "") : url;
  const scheme = SCHEME.exec(cleaned)?.[1]?.toLowerCase();
  if (scheme === undefined) return true;
  if (SAFE_SCHEMES.has(scheme)) return true;
  return scheme === "data" && SAFE_DATA_IMAGE.test(cleaned.replace(/\s/g, ""));
}

/**
 * Whether an attribute takes URLs, so its dynamic values must pass {@link isSafeUrlValue}.
 *
 * @example
 * ```ts
 * isUrlAttribute("HREF"); // true
 * isUrlAttribute("title"); // false
 * ```
 */
export function isUrlAttribute(name: string): boolean {
  const lower = name.toLowerCase();
  return SINGLE_URL.has(lower) || URL_LISTS.has(lower);
}

/**
 * Checks the value of a URL attribute, splitting list attributes such as `srcset` into their URLs.
 *
 * @example
 * ```ts
 * isSafeUrlValue("srcset", "a.png 1x, javascript:x 2x"); // false
 * ```
 */
export function isSafeUrlValue(name: string, value: string): boolean {
  const list = URL_LISTS.get(name.toLowerCase());
  if (list === undefined) return isSafeUrl(value);
  const candidates = list === "space" ? value.split(/\s+/) : value.split(list === "comma" ? "," : ";");
  // In srcset each candidate is "url [descriptor]"; the URL ends at the first space.
  return candidates.every((candidate) => isSafeUrl(candidate.trim().split(/\s+/)[0] ?? ""));
}
