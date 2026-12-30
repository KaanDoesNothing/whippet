/**
 * The files of a build inside the executable of `whippet build --compile` (decision 0301). Bun embeds them
 * read-only under a virtual root (`/$bunfs/root`, `B:\~BUN\root` on Windows), where some file system calls the
 * server relies on (`realpath`, modification times for `Last-Modified`) do not work. At startup the executable
 * therefore copies them once into a folder of the OS temp directory named after the build, and serves from there
 * exactly as `whippet start` serves `dist/`.
 */
import { existsSync } from "node:fs";
import { mkdir, readdir, rename, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";

/** Name of the manifest the compile step embeds next to the build's files. */
export const EMBED_MANIFEST = "whippet-embed.json";

/** Written last into an extracted folder: its presence means the copy is complete. */
const COMPLETE = ".whippet-complete";

/**
 * What the executable knows about its embedded files.
 *
 * @example
 * ```ts
 * const manifest: EmbedManifest = { id: "3f9a…", builtAt: 1767052800000, files: ["public/robots.txt"] };
 * ```
 */
export interface EmbedManifest {
  /** Unique per compile; names the extraction folder. */
  readonly id: string;
  /** When the executable was built, in ms since 1970: the modification time of every extracted file. */
  readonly builtAt: number;
  /** Every embedded file, relative to the build output, with `/` separators. */
  readonly files: readonly string[];
}

/**
 * Every file under `dir`, relative to it with `/` separators, sorted.
 *
 * @example
 * ```ts
 * await filesUnder("/repo/site/dist/public"); // ["index.html", "robots.txt"]
 * ```
 */
export async function filesUnder(dir: string): Promise<string[]> {
  const found: string[] = [];
  const walk = async (current: string): Promise<void> => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) found.push(relative(dir, path).split(sep).join("/"));
    }
  };
  await walk(dir);
  return found.sort();
}

function isManifest(value: unknown): value is EmbedManifest {
  if (typeof value !== "object" || value === null) return false;
  const files: unknown = Reflect.get(value, "files");
  return (
    typeof Reflect.get(value, "id") === "string" &&
    typeof Reflect.get(value, "builtAt") === "number" &&
    Array.isArray(files) &&
    files.every((file) => typeof file === "string")
  );
}

/**
 * Copies the files embedded under `from` into `<into>/whippet-<id>` and returns that folder. A folder that an
 * earlier start of the same executable completed is reused as it is. Concurrent starts each copy into a folder of
 * their own and rename it into place; the first one wins and the others use its copy.
 *
 * @example
 * ```ts
 * const root = await extractEmbedded(import.meta.dir); // "/tmp/whippet-3f9a…"
 * ```
 */
export async function extractEmbedded(from: string, into: string = tmpdir()): Promise<string> {
  const manifest: unknown = await Bun.file(join(from, EMBED_MANIFEST)).json();
  if (!isManifest(manifest)) throw new Error(`${EMBED_MANIFEST} in the executable is not a file list.`);
  const target = join(into, `whippet-${manifest.id}`);
  if (existsSync(join(target, COMPLETE))) return target;
  const stage = `${target}.${String(process.pid)}-${crypto.randomUUID().slice(0, 8)}`;
  const time = new Date(manifest.builtAt);
  for (const file of manifest.files) {
    const path = join(stage, ...file.split("/"));
    await mkdir(dirname(path), { recursive: true });
    await Bun.write(path, Bun.file(join(from, ...file.split("/"))));
    // The build time rather than the time of this start, so `Last-Modified` is the same on every instance.
    await utimes(path, time, time);
  }
  await writeFile(join(stage, COMPLETE), `${manifest.id}\n`);
  try {
    await rename(stage, target);
  } catch (error) {
    // Another start of the same build got there first, or a crashed start left an incomplete folder behind.
    if (existsSync(join(target, COMPLETE))) {
      await rm(stage, { recursive: true, force: true });
      return target;
    }
    if (!existsSync(target)) throw error;
    await rm(target, { recursive: true, force: true });
    await rename(stage, target);
  }
  return target;
}
