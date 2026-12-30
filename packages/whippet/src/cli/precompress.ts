/**
 * Precompressed variants for `whippet build` (decision 0254): every text file of at least 1 KB in the output's
 * `public/` folder (static files and prerendered pages) and extracted stylesheets gets `.br`, `.zst` and `.gz`
 * siblings at the highest levels, so `whippet start` sends them without compressing anything per request.
 */
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { compressBytes, isCompressible, MIN_COMPRESS_SIZE, VARIANT_SUFFIX, type Encoding } from "../server/compress";

const ENCODINGS = Object.keys(VARIANT_SUFFIX) as Encoding[]; // The keys of a Record<Encoding, ...> are exactly Encoding.
const SUFFIXES = Object.values(VARIANT_SUFFIX);

/** Every regular file under `dir`, hidden folders included: the copy of `public/` is served as built. */
async function filesUnder(dir: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await filesUnder(path)));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

/**
 * Writes precompressed variants of the text files under `dir` and returns how many files got them. A variant
 * that would not be smaller than the file is not written, and files that are variants already are skipped.
 * A missing folder has nothing to compress.
 *
 * @example
 * ```ts
 * await precompressDir(join(stage, "public")); // 42
 * ```
 */
export async function precompressDir(dir: string): Promise<number> {
  try {
    if (!(await stat(dir)).isDirectory()) return 0;
  } catch {
    return 0;
  }
  let count = 0;
  for (const file of await filesUnder(dir)) {
    if (SUFFIXES.some((suffix) => file.endsWith(suffix))) continue;
    if (!isCompressible(Bun.file(file).type)) continue;
    const data = new Uint8Array(await readFile(file));
    if (data.length < MIN_COMPRESS_SIZE) continue;
    let wrote = false;
    for (const encoding of ENCODINGS) {
      const compressed = compressBytes(data, encoding, "best");
      if (compressed.length >= data.length) continue;
      // Written after the file itself, so the server's "variant is at least as new" check holds.
      await writeFile(file + VARIANT_SUFFIX[encoding], compressed);
      wrote = true;
    }
    if (wrote) count++;
  }
  return count;
}
