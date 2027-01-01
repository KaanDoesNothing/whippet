/**
 * Extracts stylesheets in `whippet build` (decision 0152): from the style graph the bundler's plugin recorded,
 * one stylesheet per page (its layouts, the page, and everything they import), plus Tailwind once for all pages,
 * each written under a content hash, and a manifest the production server reads to link them.
 */
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { CONFIG_FILES, type WhippetConfig } from "../config";
import { scanConfiguredPages } from "../router/scan";
import { layerProjectPath, resolvedConfig } from "../modules/project";
import { orderStyles } from "../server/styles";
import type { StyleGraph } from "./loader";
import { MANIFEST, STYLES_DIR, pageKey, styleFileName } from "./manifest";
import { buildTailwind } from "./tailwind";

/**
 * Options of {@link extractStyles}.
 *
 * @example
 * ```ts
 * const options: ExtractOptions = { root: "/repo/site", outdir: "/repo/site/.dist-build", graph, config };
 * ```
 */
export interface ExtractOptions {
  /** The project folder. */
  readonly root: string;
  /** Where the build output is being written; it mirrors `root`. */
  readonly outdir: string;
  /** What `whippetPlugin({ styles })` recorded while bundling. */
  readonly graph: StyleGraph;
  /** The project's config, for `root`, `pages` and `tailwind`. */
  readonly config: StyleConfig;
}

/** The parts of the config that decide which pages exist and whether Tailwind runs. */
export type StyleConfig = Pick<WhippetConfig, "root" | "pages" | "tailwind">;

/**
 * Reads `root`, `pages` and `tailwind` from the project's `whippet.config.ts` (or `.js`), without the checks the
 * plugin makes: a build must not depend on the secret being set.
 *
 * @example
 * ```ts
 * const config = await readStyleConfig("/repo/site"); // { tailwind: true }
 * ```
 */
export async function readStyleConfig(root: string): Promise<StyleConfig> {
  const name = CONFIG_FILES.find((file) => existsSync(join(root, file)));
  if (name === undefined) return {};
  const module: unknown = await import(pathToFileURL(join(root, name)).href);
  const raw: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
  // With its layers and modules applied, so their pages get stylesheets too (decision 0433).
  const config = await resolvedConfig(raw, root);
  if (typeof config !== "object" || config === null) return {};
  const pick = (key: keyof StyleConfig): object => {
    const value: unknown = Reflect.get(config, key);
    return value === undefined ? {} : { [key]: value };
  };
  // The config's own type check (defineConfig) gives these fields their types.
  const picked: StyleConfig = { ...pick("root"), ...pick("pages"), ...pick("tailwind") };
  return picked;
}

/**
 * Writes the stylesheets of every page and the manifest into the build output. Returns how many stylesheet files
 * were written; without pages or styles nothing is written.
 *
 * @example
 * ```ts
 * const count = await extractStyles({ root, outdir: stage, graph, config });
 * ```
 */
export async function extractStyles(options: ExtractOptions): Promise<number> {
  const { config, graph } = options;
  const pluginRoot = resolve(options.root, config.root ?? ".");
  // Every pages folder of the config, layers and modules included (decision 0433).
  const table = scanConfiguredPages(config, pluginRoot);
  if (table === null) return 0;
  const byPath = new Map([...graph].map(([path, record]) => [resolve(path), record]));
  const tailwind =
    config.tailwind === undefined || config.tailwind === false ? "" : await buildTailwind(pluginRoot, config.tailwind);

  const files = new Map<string, string>();
  const add = (css: string): string[] => {
    if (css === "") return [];
    const name = styleFileName(css);
    files.set(name, css);
    return [name];
  };
  const shared = add(tailwind);
  const manifest: Record<string, string[]> = {};
  for (const entry of [...table.pages, ...table.notFound.values(), ...table.errors.values()]) {
    const css = orderStyles(
      [...entry.layouts, entry.file].map((path) => resolve(path)),
      (path) => path,
      (path) => byPath.get(path)?.css ?? null,
      (path) => (byPath.get(path)?.uses ?? []).map((used) => resolve(used)),
    )
      .map((style) => style.css)
      .join("\n");
    manifest[layerProjectPath(entry.file, pluginRoot) ?? pageKey(entry.file, pluginRoot)] = [...shared, ...add(css)];
  }
  if (files.size === 0) return 0;
  const dir = join(options.outdir, relative(options.root, pluginRoot), STYLES_DIR);
  await mkdir(dir, { recursive: true });
  for (const [name, css] of files) await writeFile(join(dir, name), css);
  await writeFile(join(dir, MANIFEST), `${JSON.stringify({ pages: manifest, shared }, null, 2)}\n`);
  return files.size;
}
