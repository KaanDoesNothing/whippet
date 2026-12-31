/**
 * The Open Graph files `whippet build` copies into the output (decision 0630). The built server reads `og.fonts`
 * from disk when it draws an image, relative to its own root as in development, so each font goes to the same path
 * under the output folder. The template is a `.whip` file under `app/`, which the build bundles with the pages.
 */
import { existsSync } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

/**
 * Copies the config's `og.fonts` from `root` to the same paths under `outRoot` and returns how many it copied.
 * Without `og` it copies nothing. A font outside the project is refused: the built server would look for it
 * outside its own folder.
 *
 * @example
 * ```ts
 * await buildOgFiles({ og: { template: "app/og/Card.whip", fonts: ["app/og/Inter.ttf"] } }, root, join(stage, "."));
 * // 1, and stage/app/og/Inter.ttf exists
 * ```
 */
export async function buildOgFiles(config: unknown, root: string, outRoot: string): Promise<number> {
  const og: unknown = typeof config === "object" && config !== null ? Reflect.get(config, "og") : undefined;
  const fonts: unknown = typeof og === "object" && og !== null ? Reflect.get(og, "fonts") : undefined;
  // The plugin checks the option's shape when the app starts; here only the file names matter.
  if (!Array.isArray(fonts)) return 0;
  let copied = 0;
  for (const font of fonts) {
    if (typeof font !== "string") continue;
    const source = resolve(root, font);
    const path = relative(root, source);
    if (path.startsWith("..") || isAbsolute(path)) {
      throw new Error(`og.fonts: ${font} is outside the project, where the built server cannot find it`);
    }
    if (!existsSync(source)) throw new Error(`og.fonts: ${font} does not exist`);
    const target = join(outRoot, path);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(source, target);
    copied++;
  }
  return copied;
}
