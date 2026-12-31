/**
 * What `whippet build` does for layers and modules (decision 0437): their files go into the bundle at a place
 * inside the output folder (`.whippet/layers/<n>/...` and `.whippet/modules/<n>/...`), their `public` folders are
 * copied there, and two manifests let the built app find them again without the original folders.
 */
import { existsSync, statSync } from "node:fs";
import { cp, mkdir, readdir, writeFile } from "node:fs/promises";
import { basename, join, relative, sep } from "node:path";
import { BUILT_LAYERS_DIR, BUILT_LAYERS_FILE, BUILT_MODULES_FILE } from "./layers";
import { isModuleName } from "../router/middleware";
import { MIDDLEWARE_FILE } from "../router/scan";
import { isPlainObject } from "./merge";
import { builtPath, projectAt, projectConfigAt, type Contribution, type ResolvedProject } from "./project";

const posix = (path: string): string => path.split(sep).join("/");

/** Output path of the n-th file or folder a module named. */
const contributionKey = (index: number, contribution: Contribution): string =>
  `.whippet/modules/${String(index)}/${basename(contribution.source)}`;

/** Files of a route folder that the server loads at runtime: templates, Markdown, route modules and middleware. */
async function routeFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    const isRoute = /\.(?:whip|md)$/.test(entry.name) || isModuleName(entry.name) || entry.name === MIDDLEWARE_FILE;
    if (!entry.isFile() || !isRoute) continue;
    out.push(posix(relative(dir, join(entry.parentPath, entry.name))));
  }
  return out.sort();
}

/** Output path to source file, for every layer and module file of the project. Memoized per project. */
const maps = new WeakMap<ResolvedProject, Map<string, string>>();

/**
 * The layer and module files of the project at `root` that go into the bundle, by output path, with the file each
 * is built from. `list(dir)` gives a layer's own bundled files, relative to it (the build's `bundledFiles`).
 * Empty for a project without layers or modules.
 *
 * @example
 * ```ts
 * const files = await builtFiles("/repo/site", (dir) => bundledFiles(dir));
 * files.get(".whippet/layers/0/app/pages/about.whip"); // "/repo/base/app/pages/about.whip"
 * ```
 */
export async function builtFiles(
  root: string,
  list: (dir: string) => Promise<readonly string[]>,
): Promise<Map<string, string>> {
  const project = projectAt(root);
  if (project === null) return new Map();
  const known = maps.get(project);
  if (known !== undefined) return known;
  const files = new Map<string, string>();
  const add = (source: string): void => {
    const key = builtPath(project, source);
    if (key === null) {
      throw new Error(
        `whippet: modules: ${source} is outside the project and its layers. Move it into the project, or import the module in whippet.config.ts.`,
      );
    }
    files.set(key, source);
  };
  for (const layer of project.layers.slice(0, -1)) {
    for (const file of await list(layer)) add(join(layer, file));
  }
  for (const file of project.moduleFiles) add(file);
  // Folders and files a layer's config names outside the conventional folders, such as `{ path, file }` routes.
  const fromModules = new Set(project.contributions.map((contribution) => contribution.source));
  const config: unknown = projectConfigAt(root);
  for (const key of ["pages", "api", "middleware"]) {
    const option: unknown = typeof config === "object" && config !== null ? Reflect.get(config, key) : undefined;
    for (const source of Array.isArray(option) ? option : []) {
      const path: unknown = typeof source === "string" ? source : isPlainObject(source) ? source.file : undefined;
      if (typeof path !== "string" || fromModules.has(path)) continue;
      const isDir = statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;
      for (const file of isDir ? (await routeFiles(path)).map((name) => join(path, name)) : [path]) add(file);
    }
  }
  for (const [index, contribution] of project.contributions.entries()) {
    const key = contributionKey(index, contribution);
    if (contribution.kind === "file") files.set(key, contribution.source);
    if (contribution.kind === "dir") {
      for (const file of await routeFiles(contribution.source))
        files.set(`${key}/${file}`, join(contribution.source, file));
    }
  }
  maps.set(project, files);
  return files;
}

/**
 * The file an output path of the bundle is built from: a layer's or module's file, or the project's own.
 *
 * @example
 * ```ts
 * builtSource("/repo/site", "app/pages/index.whip"); // "/repo/site/app/pages/index.whip"
 * ```
 */
export function builtSource(root: string, key: string): string {
  const project = projectAt(root);
  return (project === null ? undefined : maps.get(project)?.get(key)) ?? join(root, key);
}

/**
 * Writes the build's layer and module manifests into `stage` and copies the layers' and modules' `public`
 * folders to their place there. Does nothing for a project without layers or modules.
 *
 * @example
 * ```ts
 * await writeBuiltProject("/repo/site", "/repo/site/.dist-build");
 * ```
 */
export async function writeBuiltProject(root: string, stage: string): Promise<void> {
  const project = projectAt(root);
  if (project === null) return;
  const layers = project.layers.slice(0, -1).map((_, index) => `${BUILT_LAYERS_DIR}/${String(index)}`);
  for (const [index, layer] of project.layers.slice(0, -1).entries()) {
    const target = join(stage, BUILT_LAYERS_DIR, String(index));
    await mkdir(target, { recursive: true });
    if (existsSync(join(layer, "public"))) await cp(join(layer, "public"), join(target, "public"), { recursive: true });
  }
  const contributions = project.contributions.map((contribution, index) => ({
    module: contribution.module,
    key: contributionKey(index, contribution),
  }));
  for (const [index, contribution] of project.contributions.entries()) {
    if (contribution.kind !== "public") continue;
    await cp(contribution.source, join(stage, contributionKey(index, contribution)), { recursive: true });
  }
  await mkdir(join(stage, ".whippet"), { recursive: true });
  await writeFile(join(stage, BUILT_LAYERS_FILE), `${JSON.stringify({ layers }, null, 2)}\n`);
  await writeFile(join(stage, BUILT_MODULES_FILE), `${JSON.stringify({ contributions }, null, 2)}\n`);
}
