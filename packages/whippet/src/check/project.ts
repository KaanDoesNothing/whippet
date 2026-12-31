/**
 * Finds what `whippet check` and `whippet types` work on: the TypeScript project (from `tsconfig.json` when
 * there is one) and the `.whip` files in it.
 */
import { readdirSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import ts from "typescript";
import { ProjectError } from "./errors";

/** A TypeScript project with its `.whip` files. Paths are absolute and use forward slashes. */
export interface Project {
  /** The `tsconfig.json` in use, or `null` when none was found. */
  readonly configPath: string | null;
  /** The folder of the config, or the working directory; `.whippet/types` lives here. */
  readonly rootDir: string;
  readonly options: ts.CompilerOptions;
  /** TypeScript files of the project, without declarations generated into `.whippet/`. */
  readonly tsFiles: readonly string[];
  /** Every `.whip` file to check: those in the project plus those under the given paths. */
  readonly whipFiles: readonly string[];
  /** Files whose problems are reported: everything, or only files under the given paths. */
  readonly reported: (path: string) => boolean;
  /** Problems with the config file itself. */
  readonly configErrors: readonly ts.Diagnostic[];
}

/** Options for {@link loadProject}. */
export interface ProjectOptions {
  /** Working directory; relative paths are resolved against it. */
  readonly cwd: string;
  /** Explicit `tsconfig.json`, as given with `--project`. */
  readonly project?: string;
  /** Files or folders given on the command line. Empty means the whole project. */
  readonly paths: readonly string[];
}

const SKIPPED_DIRECTORIES = new Set(["node_modules", ".git", ".whippet", ".vercel", "dist", "coverage"]);

const DEFAULT_OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2024,
  module: ts.ModuleKind.Preserve,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  strict: true,
  skipLibCheck: true,
};

/**
 * Normalizes a path to an absolute path with forward slashes, the form TypeScript uses for file names.
 *
 * @example
 * ```ts
 * normalize("C:\\app\\views\\Login.whip"); // "C:/app/views/Login.whip"
 * ```
 */
export function normalize(path: string): string {
  return resolve(path).replaceAll("\\", "/");
}

function walk(path: string, found: string[]): void {
  const stat = statSync(path, { throwIfNoEntry: false });
  if (stat === undefined) return;
  if (stat.isFile()) {
    if (path.endsWith(".whip")) found.push(normalize(path));
    return;
  }
  if (!stat.isDirectory()) return;
  for (const entry of readdirSync(path)) {
    if (!SKIPPED_DIRECTORIES.has(entry)) walk(resolve(path, entry), found);
  }
}

/**
 * Every `.whip` file under `path` (a file or a folder), skipping `node_modules`, `.whippet`, `dist` and the like.
 *
 * @example
 * ```ts
 * findWhipFiles("examples/admin/views"); // ["C:/repo/examples/admin/views/AdminLayout.whip", ...]
 * ```
 */
export function findWhipFiles(path: string): string[] {
  const found: string[] = [];
  walk(resolve(path), found);
  return found.sort();
}

function under(path: string, roots: readonly string[]): boolean {
  return roots.some((root) => path === root || path.startsWith(root.endsWith("/") ? root : `${root}/`));
}

function parseConfig(configPath: string): ts.ParsedCommandLine {
  const host: ts.ParseConfigFileHost = {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: () => undefined,
  };
  const extra = [{ extension: ".whip", isMixedContent: false, scriptKind: ts.ScriptKind.Deferred }];
  const parsed = ts.getParsedCommandLineOfConfigFile(configPath, undefined, host, undefined, undefined, extra);
  // `undefined` only after an unrecoverable problem such as a missing file, which `loadProject` checks first.
  return parsed ?? { options: {}, fileNames: [], errors: [] };
}

/** Folders of templates in layers, from the `.whippet/layers.json` that dev, build and check write. */
function layerFolders(rootDir: string): string[] {
  const file = `${rootDir}/.whippet/layers.json`;
  if (!ts.sys.fileExists(file)) return [];
  try {
    const parsed: unknown = JSON.parse(ts.sys.readFile(file) ?? "{}");
    const list: unknown = typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, "layers") : undefined;
    if (!Array.isArray(list)) return [];
    return list
      .filter((dir): dir is string => typeof dir === "string")
      .map(normalize)
      .filter((dir) => dir !== rootDir && ts.sys.directoryExists(`${dir}/app`))
      .map((dir) => `${dir}/app`);
  } catch {
    return [];
  }
}

/**
 * Loads the project for `whippet check` or `whippet types`. The config is looked up from the first path,
 * or from the working directory, unless `project` names one.
 *
 * @example
 * ```ts
 * const project = loadProject({ cwd: process.cwd(), paths: ["views"] });
 * project.whipFiles; // ["C:/app/views/Login.whip"]
 * ```
 */
export function loadProject(options: ProjectOptions): Project {
  const paths = options.paths.map((path) => normalize(resolve(options.cwd, path)));
  const start = paths[0] ?? normalize(options.cwd);
  const startDir = statSync(start, { throwIfNoEntry: false })?.isFile() === true ? dirname(start) : start;
  const configPath =
    options.project === undefined
      ? (ts.findConfigFile(startDir, ts.sys.fileExists.bind(ts.sys)) ?? null)
      : normalize(resolve(options.cwd, options.project));
  if (configPath !== null && !ts.sys.fileExists(configPath)) {
    throw new ProjectError(`Cannot find the TypeScript config ${configPath}.`);
  }

  const parsed = configPath === null ? null : parseConfig(configPath);
  const rootDir = configPath === null ? normalize(options.cwd) : normalize(dirname(configPath));
  const fileNames = (parsed?.fileNames ?? []).map(normalize);
  const generated = `${rootDir}/.whippet/`;
  const tsFiles = fileNames.filter((file) => !file.endsWith(".whip") && !file.startsWith(generated));
  // Declarations from modules' addTypes() (decision 0438).
  const moduleTypes = `${generated}modules.d.ts`;
  if (ts.sys.fileExists(moduleTypes)) tsFiles.push(moduleTypes);
  const whip = new Set(fileNames.filter((file) => file.endsWith(".whip")));
  // The templates of layers outside the project, as `whippet dev` and `build` listed them (decision 0438).
  const layers = paths.length > 0 ? [] : layerFolders(rootDir);
  const roots = [...(paths.length > 0 ? paths : configPath === null ? [rootDir] : []), ...layers];
  for (const root of roots) for (const file of findWhipFiles(root)) whip.add(file);

  return {
    configPath: configPath === null ? null : normalize(configPath),
    rootDir,
    options: { ...(parsed?.options ?? DEFAULT_OPTIONS), noEmit: true },
    tsFiles,
    whipFiles: [...whip].sort(),
    reported: paths.length === 0 ? () => true : (path) => under(path, paths),
    configErrors: parsed?.errors ?? [],
  };
}
