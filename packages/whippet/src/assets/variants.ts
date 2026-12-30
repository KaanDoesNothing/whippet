/**
 * Resized copies of imported images for `srcset` (decision 0372), made with `Bun.Image`: no native module. The
 * build writes every copy once; a server without a build makes each one the first time it is asked for and keeps
 * it in `.whippet/assets/`.
 */
import { copyFile, mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { variantFileName } from "./names";
import type { AssetGraph, AssetRecord } from "./value";

/**
 * The bytes of `record`'s image resized to `width` pixels wide, height in proportion, in the same format.
 *
 * @example
 * ```ts
 * const bytes = await resizeImage({ source: "/app/hero.jpg", type: "image/jpeg", widths: [640] }, 640);
 * ```
 */
export async function resizeImage(record: AssetRecord, width: number): Promise<Uint8Array> {
  const image = new Bun.Image(record.source).resize(width, undefined, { withoutEnlargement: true });
  if (record.type === "image/jpeg") return image.jpeg({ quality: 80, progressive: true }).bytes();
  if (record.type === "image/webp") return image.webp({ quality: 80 }).bytes();
  return image.png({ compressionLevel: 9 }).bytes();
}

/** Writes `bytes` to `path` through a temporary name, so a reader never sees half a file. */
async function writeWhole(path: string, bytes: Uint8Array): Promise<void> {
  const temporary = `${path}.${crypto.randomUUID()}.tmp`;
  await Bun.write(temporary, bytes);
  await rename(temporary, path);
}

const pending = new Map<string, Promise<string>>();

/**
 * The path of a resized copy in `dir`, made first when it is not there yet. Concurrent requests for one copy
 * share the work.
 *
 * @example
 * ```ts
 * await cachedVariant("/app/.whippet/assets", "hero.3f9a0c1d2e4b5a6c.jpg", record, 640);
 * // "/app/.whippet/assets/hero.3f9a0c1d2e4b5a6c.640w.jpg"
 * ```
 */
export function cachedVariant(dir: string, name: string, record: AssetRecord, width: number): Promise<string> {
  const path = join(dir, variantFileName(name, width));
  const running = pending.get(path);
  if (running !== undefined) return running;
  const made = (async () => {
    if (!(await Bun.file(path).exists())) {
      await mkdir(dir, { recursive: true });
      await writeWhole(path, await resizeImage(record, width));
    }
    return path;
  })().finally(() => pending.delete(path));
  pending.set(path, made);
  return made;
}

/**
 * Writes every recorded asset into `dir` under its served name, with its resized copies, and returns how many
 * files it wrote. `whippet build` calls it with `<output>/_whippet/assets`.
 *
 * @example
 * ```ts
 * await writeAssets(graph, join(stage, ASSETS_DIR)); // 5
 * ```
 */
export async function writeAssets(graph: AssetGraph, dir: string): Promise<number> {
  if (graph.size === 0) return 0;
  await mkdir(dir, { recursive: true });
  let count = 0;
  for (const [name, record] of graph) {
    await copyFile(record.source, join(dir, name));
    count++;
    for (const width of record.widths) {
      await Bun.write(join(dir, variantFileName(name, width)), await resizeImage(record, width));
      count++;
    }
  }
  return count;
}
