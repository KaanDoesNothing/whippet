/**
 * The file system driver (decision 0402): one file per key under a base folder. Key segments become folder and
 * file names through an encoding that only ever produces `a-z`, `0-9`, `-` and `_`, so no key can name `..`, an
 * absolute path, a Windows device name (`con`, `nul`) or two keys that differ only in case on a case-insensitive
 * disk.
 */
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { isExpired, type StorageDriver } from "./driver";

/**
 * Options of {@link fsDriver}.
 *
 * @example
 * ```ts
 * const options: FsDriverOptions = { base: ".whippet/cache" };
 * ```
 */
export interface FsDriverOptions {
  /** The folder that holds the files. Created when missing. */
  readonly base: string;
}

/** Extension of value files; folders have none, so `a` (a value) and `a:b` (below a folder) never collide. */
const VALUE = ".v";
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)$/;

function escapeByte(byte: number): string {
  return `_${byte.toString(16).padStart(2, "0")}`;
}

/**
 * Encodes one key segment as a safe file name: `a-z`, `0-9` and `-` stay, every other byte becomes `_` and two
 * hex digits. A segment that is a Windows device name gets its first letter escaped.
 *
 * @example
 * ```ts
 * encodeSegment("Home Page"); // "_48ome_20_50age"
 * encodeSegment(".."); // "_2e_2e"
 * ```
 */
export function encodeSegment(segment: string): string {
  let out = "";
  for (const byte of new TextEncoder().encode(segment)) {
    const char = String.fromCharCode(byte);
    out += /[a-z0-9-]/.test(char) ? char : escapeByte(byte);
  }
  return RESERVED.test(out) ? escapeByte(out.charCodeAt(0)) + out.slice(1) : out;
}

/**
 * Decodes a file name written by {@link encodeSegment}, or returns `null` for a name it never writes.
 *
 * @example
 * ```ts
 * decodeSegment("_48ome"); // "Home"
 * ```
 */
export function decodeSegment(name: string): string | null {
  if (!/^(?:[a-z0-9-]|_[0-9a-f]{2})+$/.test(name)) return null;
  const bytes: number[] = [];
  for (let i = 0; i < name.length; i += 1) {
    if (name[i] === "_") {
      bytes.push(parseInt(name.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(name.charCodeAt(i));
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

function parse(content: string): { readonly value: string; readonly expiresAt: number | undefined } | null {
  const newline = content.indexOf("\n");
  if (newline < 0) return null;
  const head = content.slice(0, newline);
  return { value: content.slice(newline + 1), expiresAt: head === "-" ? undefined : Number(head) };
}

/**
 * A driver that writes each value to a file under `base`, with its expiry on the first line. Writes go to a
 * temporary file that is then renamed, so a reader never sees half a value.
 *
 * @example
 * ```ts
 * import { createStorage, fsDriver } from "whippet-lang/storage";
 * const store = createStorage({ "": fsDriver({ base: "/srv/app/.whippet/data" }) });
 * ```
 */
export function fsDriver(options: FsDriverOptions): StorageDriver {
  const base = resolve(options.base);
  const pathOf = (key: string, suffix: string): string => {
    const path = join(base, ...key.split(":").map(encodeSegment)) + suffix;
    // Defense in depth: the encoding cannot leave `base`, and this check would catch a mistake in it.
    const rel = relative(base, path);
    if (rel === "" || rel.startsWith("..") || rel.includes(`..${sep}`)) {
      throw new Error(`whippet: storage: the key ${JSON.stringify(key)} does not map to a file under ${base}.`);
    }
    return path;
  };
  const folderOf = (prefix: string): string => (prefix === "" ? base : pathOf(prefix.slice(0, -1), ""));
  const read = async (key: string): Promise<string | null> => {
    const file = pathOf(key, VALUE);
    let content: string;
    try {
      content = await readFile(file, "utf8");
    } catch {
      return null;
    }
    const entry = parse(content);
    if (entry === null) return null;
    if (isExpired(entry.expiresAt)) {
      await rm(file, { force: true });
      return null;
    }
    return entry.value;
  };
  const walk = async (dir: string, prefix: string, found: string[]): Promise<void> => {
    if (!existsSync(dir)) return;
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        const segment = decodeSegment(entry.name);
        if (segment !== null) await walk(join(dir, entry.name), `${prefix}${segment}:`, found);
      } else if (entry.name.endsWith(VALUE)) {
        const segment = decodeSegment(entry.name.slice(0, -VALUE.length));
        if (segment !== null) found.push(`${prefix}${segment}`);
      }
    }
  };
  return {
    name: "fs",
    get: read,
    async set(key, value, expiresAt) {
      const file = pathOf(key, VALUE);
      await mkdir(dirname(file), { recursive: true });
      const temp = `${file}.${crypto.randomUUID()}.tmp`;
      await writeFile(temp, `${expiresAt === undefined ? "-" : String(expiresAt)}\n${value}`);
      await rename(temp, file);
    },
    has: async (key) => (await read(key)) !== null,
    async remove(key) {
      await rm(pathOf(key, VALUE), { force: true });
    },
    async keys(prefix) {
      const found: string[] = [];
      await walk(folderOf(prefix), prefix, found);
      const live: string[] = [];
      for (const key of found) if ((await read(key)) !== null) live.push(key);
      return live;
    },
    async clear(prefix) {
      if (prefix === "") {
        for (const name of existsSync(base) ? await readdir(base) : []) {
          await rm(join(base, name), { recursive: true, force: true });
        }
        return;
      }
      await rm(folderOf(prefix), { recursive: true, force: true });
    },
  };
}
