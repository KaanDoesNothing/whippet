/**
 * The asset half of the Bun plugin (decision 0370): `import hero from "./hero.jpg"` in a template or a TypeScript
 * file loads a module whose default export holds the content-hashed URL, the type and, for images, the size and
 * the widths of the resized copies. The file itself is recorded, so the plugin serves it and `whippet build`
 * copies it; nothing else on disk is ever served from the asset URL folder.
 */
import type { PluginBuilder } from "bun";
import { fileURLToPath } from "node:url";
import { ASSET_FILE, ASSET_TYPES, IMAGE_EXTENSIONS, assetFileName, extensionOf, variantWidths } from "./names";
import { imageSize } from "./size";
import { assetGraph, type AssetGraph } from "./value";

// Generated modules import the values from this exact file, so they share the plugin's base path.
const VALUE_PATH = fileURLToPath(new URL("./value.ts", import.meta.url)).replaceAll("\\", "/");

/**
 * The source of the module an asset file loads as, after recording the file in `graph`.
 *
 * @example
 * ```ts
 * await assetModule("/app/assets/logo.svg", graph);
 * // 'import { imageAsset } from "…/value.ts";\nexport default imageAsset("logo.3f9a….svg", "image/svg+xml", 120, 40, []);\n'
 * ```
 */
export async function assetModule(path: string, graph: AssetGraph): Promise<string> {
  const bytes = await Bun.file(path).bytes();
  const extension = extensionOf(path);
  const type = ASSET_TYPES[extension] ?? "application/octet-stream";
  const name = assetFileName(path, bytes);
  const header = `import { asset, imageAsset } from ${JSON.stringify(VALUE_PATH)};\n`;
  if (!IMAGE_EXTENSIONS.has(extension)) {
    graph.set(name, { source: path, type, widths: [] });
    return `${header}export default asset(${JSON.stringify(name)}, ${JSON.stringify(type)});\n`;
  }
  const { width, height } = await imageSize(path, extension, bytes);
  const widths = variantWidths(extension, width);
  graph.set(name, { source: path, type, widths });
  const args = [JSON.stringify(name), JSON.stringify(type), String(width), String(height), JSON.stringify(widths)];
  return `${header}export default imageAsset(${args.join(", ")});\n`;
}

/**
 * Registers asset handling on a Bun plugin: image and font files load as asset values, from templates and
 * TypeScript alike. The file is read on every load, so `bun --hot` sees a changed image.
 *
 * @example
 * ```ts
 * setup(build) {
 *   setupAssets(build, graph);
 * }
 * ```
 */
export function setupAssets(build: PluginBuilder, graph: AssetGraph = assetGraph()): void {
  build.onLoad({ filter: ASSET_FILE }, async (args) => ({
    contents: await assetModule(args.path, graph),
    loader: "ts",
  }));
}
