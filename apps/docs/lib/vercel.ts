/**
 * The last step of a Vercel build of the docs (decision 0491): removes the `.br`, `.zst` and `.gz` copies that
 * `bun run docs:build` writes next to every file. Caddy serves them as they are (decision 0490), but Vercel compresses
 * responses itself, so on Vercel they would only be extra files to upload, reachable at their own URLs.
 */
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { DOCS_ROOT } from "./paths";

const COPIES = [".br", ".zst", ".gz"];

/**
 * Deletes every precompressed copy under `root` and returns how many it removed.
 *
 * @example
 * await removeCompressedCopies("apps/docs/dist/public"); // 1234
 */
export async function removeCompressedCopies(root: string): Promise<number> {
  const files = await readdir(root, { recursive: true, withFileTypes: true });
  const copies = files.filter((file) => file.isFile() && COPIES.some((ending) => file.name.endsWith(ending)));
  await Promise.all(copies.map((file) => rm(join(file.parentPath, file.name))));
  return copies.length;
}

if (import.meta.main) {
  const removed = await removeCompressedCopies(join(DOCS_ROOT, "dist/public"));
  console.log(`docs: removed ${String(removed)} precompressed copies; Vercel compresses responses itself.`);
}
