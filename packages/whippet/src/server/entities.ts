/**
 * Decodes the character references that matter for security checks.
 *
 * Literal attribute text from a template is written to the page as the author wrote it, so the browser decodes
 * its character references. Before checking a URL scheme or a style value, we must see what the browser will
 * see. Every construct those checks look for (`javascript:`, `;`, `url(`, `\`) is ASCII, so it is enough to
 * decode numeric references and every named reference that stands for an ASCII character. Other named
 * references are left as written; they can never produce a character the checks care about.
 *
 * Decoding too much only makes the checks stricter, so legacy references without `;` are decoded as well.
 */

// A Map, not an object: names come from the page, and `&constructor;` must not find Object.prototype.
const ASCII_NAMED: ReadonlyMap<string, string> = new Map([
  ["tab", "\t"],
  ["newline", "\n"],
  ["excl", "!"],
  ["quot", '"'],
  ["num", "#"],
  ["dollar", "$"],
  ["percnt", "%"],
  ["amp", "&"],
  ["apos", "'"],
  ["lpar", "("],
  ["rpar", ")"],
  ["ast", "*"],
  ["midast", "*"],
  ["plus", "+"],
  ["comma", ","],
  ["period", "."],
  ["sol", "/"],
  ["colon", ":"],
  ["semi", ";"],
  ["lt", "<"],
  ["equals", "="],
  ["gt", ">"],
  ["quest", "?"],
  ["commat", "@"],
  ["lsqb", "["],
  ["lbrack", "["],
  ["bsol", "\\"],
  ["rsqb", "]"],
  ["rbrack", "]"],
  ["hat", "^"],
  ["lowbar", "_"],
  ["underbar", "_"],
  ["grave", "`"],
  ["diacriticalgrave", "`"],
  ["lcub", "{"],
  ["lbrace", "{"],
  ["verbar", "|"],
  ["vert", "|"],
  ["verticalline", "|"],
  ["rcub", "}"],
  ["rbrace", "}"],
]);

const REFERENCE = /&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([a-zA-Z]+));?/g;

function fromDigits(digits: string, radix: number): string {
  // Browsers accept any number of leading zeros (`&#x0000061;` is "a"), so strip them before measuring.
  const significant = digits.replace(/^0+/, "");
  const code = significant.length > 8 ? Infinity : Number.parseInt(significant || "0", radix);
  // The HTML parser maps 0, surrogates and out-of-range values to U+FFFD.
  if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return "�";
  return String.fromCodePoint(code);
}

/**
 * Decodes numeric character references and named references for ASCII characters.
 *
 * Named references are matched without regard to case. HTML itself is case-sensitive here, but treating
 * `&COLON;` as `:` can only make a check stricter.
 *
 * @example
 * ```ts
 * decodeForCheck("java&#115;cript&colon;"); // "javascript:"
 * decodeForCheck("&copy;"); // "&copy;" (not ASCII, left as written)
 * ```
 */
export function decodeForCheck(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(REFERENCE, (match, decimal?: string, hex?: string, name?: string) => {
    if (decimal !== undefined) return fromDigits(decimal, 10);
    if (hex !== undefined) return fromDigits(hex, 16);
    return (name === undefined ? undefined : ASCII_NAMED.get(name.toLowerCase())) ?? match;
  });
}
