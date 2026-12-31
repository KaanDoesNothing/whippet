/**
 * Layers (decision 0433): `extends: ["../base", "some-package"]` in `whippet.config.ts`. Each layer is a folder
 * shaped like a project; its config merges under the project's, and its `app/pages`, `app/api`,
 * `app/middleware`, `app/components` and `public` folders sit under the project's, which win on the same path.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { CONFIG_FILES } from "../config";
import { isPlainObject } from "./merge";

/** One resolved layer: its folder and its config file's default export (`{}` without one). */
export interface Layer {
  readonly root: string;
  readonly config: Readonly<Record<string, unknown>>;
}

/**
 * Where `whippet build` copies layers inside its output, and the manifest that lists them there. A built app
 * reads the manifest instead of resolving `extends` again, because the layer folders are not shipped.
 */
export const BUILT_LAYERS_DIR = ".whippet/layers";
/** The manifest of a build's layers, under its output folder. */
export const BUILT_LAYERS_FILE = ".whippet/built-layers.json";
/** The manifest of the files modules named, under a build's output folder (decision 0437). */
export const BUILT_MODULES_FILE = ".whippet/built-modules.json";

function fail(problem: string, fix: string): never {
  throw new TypeError(`whippet: extends: ${problem}. ${fix}.`);
}

/**
 * Imports the config file of a folder and returns its default export, or `{}` when it has none. A layer's config
 * needs no `secret`: only the project's is used.
 *
 * @example
 * ```ts
 * await importLayerConfig("/repo/base"); // { head: { ... } }
 * ```
 */
export async function importLayerConfig(dir: string): Promise<Record<string, unknown>> {
  const name = CONFIG_FILES.find((file) => existsSync(join(dir, file)));
  if (name === undefined) return {};
  const module: unknown = await import(pathToFileURL(join(dir, name)).href);
  const config: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
  if (!isPlainObject(config)) {
    fail(`${join(dir, name)} has no config object as its default export`, "Export default defineConfig({ ... })");
  }
  return config;
}

/**
 * The folder of an `extends` entry: a path relative to the extending layer, or a package name resolved from it.
 *
 * @example
 * ```ts
 * layerFolder("../base", "/repo/site"); // "/repo/base"
 * layerFolder("@acme/whippet-theme", "/repo/site"); // "/repo/site/node_modules/@acme/whippet-theme"
 * ```
 */
export function layerFolder(spec: string, from: string): string {
  if (spec.startsWith(".") || isAbsolute(spec)) {
    const dir = resolve(from, spec);
    if (!existsSync(dir)) fail(`"${spec}" is not a folder (looked for ${dir})`, "Check the path");
    return dir;
  }
  try {
    return dirname(Bun.resolveSync(`${spec}/package.json`, from));
  } catch {
    return fail(
      `"${spec}" is neither a folder nor an installed package`,
      `Install it with bun add ${spec}, or fix the name`,
    );
  }
}

const specsOf = (config: Readonly<Record<string, unknown>>, dir: string): string[] => {
  const value = config.extends;
  if (value === undefined) return [];
  const list: unknown[] = typeof value === "string" ? [value] : Array.isArray(value) ? value : [value];
  return list.map((spec) => {
    if (typeof spec !== "string")
      fail(`${dir}: every entry must be a path or a package name`, 'Write extends: ["../base"]');
    return spec;
  });
};

/**
 * The layers of a project, base first, the project's own folder not included. Entries later in `extends` win over
 * earlier ones, and a layer's own `extends` come before it. A layer reached twice is used once, at its first place;
 * a cycle is an error. In a build's output, the layers come from its manifest instead.
 *
 * @example
 * ```ts
 * (await resolveLayers("/repo/site", { extends: ["../base"] })).map((layer) => layer.root); // ["/repo/base"]
 * ```
 */
export async function resolveLayers(root: string, config: Readonly<Record<string, unknown>>): Promise<Layer[]> {
  const built = builtLayers(root);
  if (built !== null) {
    return Promise.all(built.map(async (dir) => ({ root: dir, config: await importLayerConfig(dir) })));
  }
  const out: Layer[] = [];
  const visit = async (dir: string, layerConfig: Readonly<Record<string, unknown>>, stack: readonly string[]) => {
    for (const spec of specsOf(layerConfig, dir)) {
      const child = layerFolder(spec, dir);
      if (stack.includes(child)) fail(`${[...stack, child].join(" -> ")} is a cycle`, "Remove one of the entries");
      if (child === resolve(root) || out.some((layer) => layer.root === child)) continue;
      const childConfig = await importLayerConfig(child);
      await visit(child, childConfig, [...stack, child]);
      out.push({ root: child, config: childConfig });
    }
  };
  await visit(resolve(root), config, [resolve(root)]);
  return out;
}

/**
 * The layer folders listed by a build's manifest, or `null` outside a build's output.
 *
 * @example
 * ```ts
 * builtLayers("/repo/site/dist"); // ["/repo/site/dist/.whippet/layers/0"]
 * ```
 */
export function builtLayers(root: string): string[] | null {
  const file = join(root, BUILT_LAYERS_FILE);
  if (!existsSync(file)) return null;
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
  const list = isPlainObject(parsed) ? parsed.layers : undefined;
  if (!Array.isArray(list)) return null;
  return list.filter((entry) => typeof entry === "string").map((entry) => join(root, entry));
}

/**
 * The files modules named at build time, in order, by module name and output path; `null` outside a build's
 * output. A fresh list on each call: the caller consumes it.
 *
 * @example
 * ```ts
 * builtContributions("/repo/site/dist"); // [{ module: "analytics", key: ".whippet/modules/0/beacon.ts" }]
 * ```
 */
export function builtContributions(root: string): { module: string; key: string }[] | null {
  const file = join(root, BUILT_MODULES_FILE);
  if (!existsSync(file)) return null;
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
  const list = isPlainObject(parsed) ? parsed.contributions : undefined;
  if (!Array.isArray(list)) return null;
  return list.flatMap((entry: unknown) =>
    isPlainObject(entry) && typeof entry.module === "string" && typeof entry.key === "string"
      ? [{ module: entry.module, key: entry.key }]
      : [],
  );
}
