/**
 * Where the docs project and the repository are on disk. The pages, the config and their helpers are bundled into
 * `dist/server.js` by `whippet build`, where `import.meta.dir` is the output folder, not `lib/`; so the docs root is
 * found by walking up to the `package.json` named `docs`, which works from the sources and from the bundle alike.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

function findDocsRoot(from: string): string {
  for (let dir = from; ; dir = dirname(dir)) {
    const manifest = join(dir, "package.json");
    if (existsSync(manifest)) {
      const parsed: unknown = JSON.parse(readFileSync(manifest, "utf8"));
      if (typeof parsed === "object" && parsed !== null && Reflect.get(parsed, "name") === "docs") return dir;
    }
    if (dirname(dir) === dir) throw new Error(`No docs package.json above ${from}`);
  }
}

/**
 * The docs project folder, `apps/docs`.
 *
 * @example
 * join(DOCS_ROOT, "src/samples"); // ".../apps/docs/src/samples"
 */
export const DOCS_ROOT = findDocsRoot(import.meta.dir);

/**
 * The repository root, which component ids and paths in messages are relative to.
 *
 * @example
 * join(REPO_ROOT, "packages/whippet/src/bun.ts");
 */
export const REPO_ROOT = join(DOCS_ROOT, "../..");

/**
 * Imports a docs module by its path relative to the docs root at runtime, so `whippet build` does not bundle it.
 * Used for the build-time machinery (Shiki, the compiler, the type checker), which the pages only need while they
 * are prerendered, from the repository's own sources.
 *
 * @example
 * const { sampleData } = await importFromDocs<typeof import("./samples")>("lib/samples.ts");
 */
export async function importFromDocs<Module>(path: string): Promise<Module> {
  // A computed specifier keeps the bundler from inlining the module; the caller names its type.
  return (await import(join(DOCS_ROOT, path))) as Module;
}
