/**
 * File types read from a file's first bytes, never from its name or its `Content-Type` (decision 0454): both come
 * from the browser and say whatever the sender wants. `evil.html` renamed to `cat.png` is HTML, and this module
 * says so by not recognising it as an image.
 */

/**
 * A type `upload({ types })` may allow. SVG and HTML are not on the list: both can carry scripts.
 *
 * @example
 * ```ts
 * const types: UploadType[] = ["image/png", "image/jpeg"];
 * ```
 */
export type UploadType =
  | "image/png"
  | "image/jpeg"
  | "image/gif"
  | "image/webp"
  | "image/avif"
  | "application/pdf"
  | "application/zip"
  | "audio/mpeg"
  | "audio/wav"
  | "audio/ogg"
  | "video/mp4"
  | "video/webm"
  | "text/plain"
  | "text/csv";

/** The extension each type is stored and offered for download with. */
export const EXTENSIONS: Readonly<Record<UploadType, string>> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "image/avif": ".avif",
  "application/pdf": ".pdf",
  "application/zip": ".zip",
  "audio/mpeg": ".mp3",
  "audio/wav": ".wav",
  "audio/ogg": ".ogg",
  "video/mp4": ".mp4",
  "video/webm": ".webm",
  "text/plain": ".txt",
  "text/csv": ".csv",
};

/**
 * Whether `value` is a type this module can recognise.
 *
 * @example
 * ```ts
 * isUploadType("image/svg+xml"); // false
 * ```
 */
export function isUploadType(value: string): value is UploadType {
  return Object.hasOwn(EXTENSIONS, value);
}

/** How many leading bytes {@link sniff} needs. */
export const SNIFF_BYTES = 4096;

const ascii = (bytes: Uint8Array, at: number, text: string): boolean =>
  Array.from({ length: text.length }, (_, index) => text.charCodeAt(index)).every(
    (code, index) => bytes[at + index] === code,
  );

const starts = (bytes: Uint8Array, prefix: readonly number[], at = 0): boolean =>
  prefix.every((byte, index) => bytes[at + index] === byte);

/** Binary formats, by their signature. */
function binaryType(bytes: Uint8Array): UploadType | null {
  if (starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (starts(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (ascii(bytes, 0, "GIF87a") || ascii(bytes, 0, "GIF89a")) return "image/gif";
  if (ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WEBP")) return "image/webp";
  if (ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WAVE")) return "audio/wav";
  if (ascii(bytes, 4, "ftyp")) {
    // ISO media: the major brand says whether it is an AVIF image or an MP4 video.
    return ascii(bytes, 8, "avif") || ascii(bytes, 8, "avis") ? "image/avif" : "video/mp4";
  }
  if (ascii(bytes, 0, "%PDF-")) return "application/pdf";
  if (starts(bytes, [0x50, 0x4b, 0x03, 0x04]) || starts(bytes, [0x50, 0x4b, 0x05, 0x06])) return "application/zip";
  if (ascii(bytes, 0, "ID3") || starts(bytes, [0xff, 0xfb]) || starts(bytes, [0xff, 0xf3])) return "audio/mpeg";
  if (ascii(bytes, 0, "OggS")) return "audio/ogg";
  if (starts(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return "video/webm";
  return null;
}

/**
 * Markup a browser would run if it ever sniffed the file: refused as text, so `text/plain` never holds HTML.
 * The check is on the start of the file, after whitespace and a byte-order mark, as browsers sniff.
 */
const MARKUP = /^\s*<(?:!doctype|html|head|body|script|svg|iframe|\?xml|!--|[a-z]+[\s>/])/i;

/** The byte-order mark, which browsers skip before sniffing. */
const BOM = String.fromCharCode(0xfeff);

/** Text: valid UTF-8 without NUL bytes (no binary file passes) and without leading markup. */
function isText(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false;
  let text: string;
  try {
    // A multi-byte character cut at the end of the sample is not an error: `stream` decoding keeps it pending.
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: true });
  } catch {
    return false;
  }
  return !MARKUP.test(text.startsWith(BOM) ? text.slice(1) : text);
}

/**
 * The type of a file from its first bytes ({@link SNIFF_BYTES} are enough), or `null` when it is none of the
 * {@link UploadType}s. Text is `text/plain`; whether it may count as `text/csv` is the caller's choice, since CSV
 * has no signature.
 *
 * @example
 * ```ts
 * sniff(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])); // "image/png"
 * sniff(new TextEncoder().encode("<html><script>")); // null
 * ```
 */
export function sniff(bytes: Uint8Array): UploadType | null {
  if (bytes.byteLength === 0) return null;
  return binaryType(bytes) ?? (isText(bytes) ? "text/plain" : null);
}

/**
 * The allowed type a file is, or `null`. Text counts as `text/csv` when CSV is allowed and plain text is not.
 *
 * @example
 * ```ts
 * allowedType(firstBytes, ["image/png", "image/jpeg"]); // "image/png" or null
 * ```
 */
export function allowedType(bytes: Uint8Array, allowed: readonly UploadType[]): UploadType | null {
  const type = sniff(bytes);
  if (type === null) return null;
  if (allowed.includes(type)) return type;
  return type === "text/plain" && allowed.includes("text/csv") ? "text/csv" : null;
}

/** Control characters, bidirectional marks and overrides, and the characters Windows forbids in names. */
function unsafe(code: number): boolean {
  return (
    code < 0x20 ||
    (code >= 0x7f && code <= 0x9f) ||
    code === 0x200e ||
    code === 0x200f ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069) ||
    '<>:"|?*'.includes(String.fromCodePoint(code))
  );
}

/** Names Windows reserves for devices, whatever the extension. */
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)$/i;

/**
 * A file name safe to show and to offer in `Content-Disposition`: no directories, no control or bidirectional
 * override characters, nothing Windows refuses, at most 100 characters, and the extension of the type the file
 * really is. It is for display only: files are stored under a random key, never under this name.
 *
 * @example
 * ```ts
 * safeFileName("../../etc/passwd", "text/plain"); // "passwd.txt"
 * safeFileName("cat.png.exe", "image/png"); // "cat.png.png"
 * ```
 */
export function safeFileName(name: string, type: UploadType): string {
  const base = name.split(/[\\/]/).at(-1) ?? "";
  const cleaned = Array.from(base.normalize("NFC"))
    .filter((char) => !unsafe(char.codePointAt(0) ?? 0))
    .join("")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+|[.\s]+$/g, "");
  const extension = EXTENSIONS[type];
  // The sent extension always goes: the real one replaces it.
  const dot = cleaned.lastIndexOf(".");
  let stem = dot > 0 ? cleaned.slice(0, dot) : cleaned;
  stem = Array.from(stem)
    .slice(0, 100 - extension.length)
    .join("")
    .replace(/[.\s]+$/, "");
  if (stem === "" || RESERVED.test(stem)) stem = stem === "" ? "upload" : `_${stem}`;
  return `${stem}${extension}`;
}
