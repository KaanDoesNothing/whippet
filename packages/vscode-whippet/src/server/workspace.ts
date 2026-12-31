/**
 * The language server's view of the files: open documents over the disk, one TypeScript `LanguageService` per
 * project, and the shadow of each `.whip` file, rebuilt only when its version changes (decision 0232).
 */
import { dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import {
  analyze,
  loadProject,
  normalize,
  parse,
  shadow,
  shadowImports,
  tableForFile,
  type Diagnostic,
  type Project,
  type ShadowFile,
} from "./whippet";

/** A `.whip` file as the server sees it: its shadow, and the service that type-checks it. */
export interface WhipState {
  readonly file: ShadowFile;
  /** The shadow's file name in the service, `<file>.whip.ts`. */
  readonly shadowName: string;
  readonly service: ts.LanguageService;
  /** Parser and analysis diagnostics; with errors among them, type diagnostics are skipped. */
  readonly compilerDiagnostics: readonly Diagnostic[];
}

/** Options for {@link createWorkspace}. */
export interface WorkspaceOptions {
  /**
   * A file to resolve `whippet-lang` from when a project cannot, such as a template outside any package. Shadows
   * import it for `Component` and, through it, `elysia` for `t`.
   */
  readonly fallbackFrom: string;
}

/** Files the server knows, keyed by normalized path. */
export interface Workspace {
  /** Records the text of an open document. */
  readonly open: (path: string, text: string, version: number) => void;
  /** Forgets an open document; the file on disk is used again. */
  readonly close: (path: string) => void;
  /** A file changed on disk: drop what was read from it. A new or deleted file reloads its projects. */
  readonly changed: (path: string, created: boolean) => void;
  /** The current text of a file: the open document, or the disk. */
  readonly text: (path: string) => string | undefined;
  /** The shadow and service of a `.whip` file, or `undefined` when it cannot be read. */
  readonly whip: (path: string) => WhipState | undefined;
  /** The `.whip` path a shadow name stands for, or `null` for any other file. */
  readonly whipOf: (fileName: string) => string | null;
}

const SHADOW_SUFFIX = ".ts";

/**
 * A normalized absolute path for a `file:` URI: forward slashes and an upper-case drive letter, so a path from
 * VS Code (`c:`) and one from a `tsconfig.json` (`C:`) are the same key.
 *
 * @example
 * ```ts
 * uriToPath("file:///c%3A/app/views/Login.whip"); // "C:/app/views/Login.whip"
 * ```
 */
export function uriToPath(uri: string): string {
  return canonical(normalize(fileURLToPath(uri)));
}

/**
 * The `file:` URI of a normalized path.
 *
 * @example
 * ```ts
 * pathToUri("C:/app/views/Login.whip"); // "file:///C:/app/views/Login.whip"
 * ```
 */
export function pathToUri(path: string): string {
  return pathToFileURL(path).href;
}

function canonical(path: string): string {
  return /^[a-z]:\//.test(path) ? `${path.charAt(0).toUpperCase()}${path.slice(1)}` : path;
}

interface Entry {
  readonly key: string;
  readonly version: string;
  readonly state: WhipState;
}

interface ProjectEntry {
  readonly project: Project;
  readonly service: ts.LanguageService;
}

/**
 * Creates the workspace of a language server.
 *
 * @example
 * ```ts
 * const workspace = createWorkspace({ fallbackFrom: __filename });
 * workspace.open("C:/app/views/Login.whip", text, 1);
 * workspace.whip("C:/app/views/Login.whip")?.compilerDiagnostics;
 * ```
 */
export function createWorkspace(options: WorkspaceOptions): Workspace {
  const documents = new Map<string, { readonly text: string; readonly version: number }>();
  // Bumped when a file changes on disk, so the service sees a new version without reading the disk to compare.
  const diskVersions = new Map<string, number>();
  const shadows = new Map<string, Entry>();
  const projects = new Map<string, ProjectEntry>();
  const registry = ts.createDocumentRegistry(ts.sys.useCaseSensitiveFileNames);
  let generation = 0;

  const versionOf = (path: string): string => {
    const open = documents.get(path);
    return open === undefined ? `disk:${String(diskVersions.get(path) ?? 0)}` : `open:${String(open.version)}`;
  };
  const text = (path: string): string | undefined => documents.get(path)?.text ?? ts.sys.readFile(path);
  const whipOf = (fileName: string): string | null =>
    fileName.endsWith(`.whip${SHADOW_SUFFIX}`) ? canonical(fileName.slice(0, -SHADOW_SUFFIX.length)) : null;

  const shadowFile = (path: string, rootDir: string): ShadowFile | undefined => {
    const key = versionOf(path);
    const cached = shadows.get(path);
    if (cached?.version === key && cached.key === rootDir) return cached.state.file;
    const source = text(path);
    if (source === undefined) return undefined;
    const filename = path.startsWith(`${rootDir}/`) ? path.slice(rootDir.length + 1) : path;
    const parsed = parse(source, filename);
    const typed = shadow(parsed.file, source, { filename });
    // Opt-in auto-imports (decision 0447): appended after the shadow, so no mapped offset moves.
    const table = tableForFile(path);
    const extra = table === null ? "" : shadowImports(source, path, filename, table);
    const file: ShadowFile = {
      path,
      source,
      parseDiagnostics: parsed.diagnostics,
      tree: parsed.file,
      shadow: extra === "" ? typed : { ...typed, code: typed.code + extra },
    };
    const entry = projectFor(path);
    shadows.set(path, {
      key: rootDir,
      version: key,
      state: {
        file,
        shadowName: `${path}${SHADOW_SUFFIX}`,
        service: entry.service,
        compilerDiagnostics: [...parsed.diagnostics, ...analyze(parsed.file, source, filename)],
      },
    });
    return file;
  };

  function createService(project: Project): ts.LanguageService {
    // Without a cache, every new program (a file opened, a name typed in an import) resolves the imports of all
    // of its files again, hundreds of declaration files for Elysia alone.
    const cache = ts.createModuleResolutionCache(project.rootDir, (name) => name, project.options);
    const fallbackEntry = (): string | undefined =>
      ts.resolveModuleName("whippet-lang", options.fallbackFrom, project.options, ts.sys, cache).resolvedModule
        ?.resolvedFileName;
    const host: ts.LanguageServiceHost = {
      getCompilationSettings: () => project.options,
      getCurrentDirectory: () => project.rootDir,
      getDefaultLibFileName: (settings) => ts.getDefaultLibFilePath(settings),
      getProjectVersion: () => String(generation),
      getScriptFileNames: () => {
        const open = [...documents.keys()].filter((path) => path.endsWith(".whip") && owner(path) === project);
        const whip = new Set([...project.whipFiles.map(canonical), ...open]);
        return [...project.tsFiles, ...[...whip].map((path) => `${path}${SHADOW_SUFFIX}`)];
      },
      getScriptVersion: (fileName) => versionOf(whipOf(fileName) ?? canonical(fileName)),
      getScriptSnapshot: (fileName) => {
        const whip = whipOf(fileName);
        const content = whip === null ? text(canonical(fileName)) : shadowFile(whip, project.rootDir)?.shadow.code;
        return content === undefined ? undefined : ts.ScriptSnapshot.fromString(content);
      },
      fileExists: (fileName) => {
        const whip = whipOf(fileName);
        return whip === null ? ts.sys.fileExists(fileName) : text(whip) !== undefined;
      },
      readFile: (fileName) => {
        const whip = whipOf(fileName);
        return whip === null ? text(canonical(fileName)) : shadowFile(whip, project.rootDir)?.shadow.code;
      },
      directoryExists: (name) => ts.sys.directoryExists(name),
      getDirectories: (name) => ts.sys.getDirectories(name),
      realpath: (name) => ts.sys.realpath?.(name) ?? name,
      useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
      resolveModuleNameLiterals: (literals, containingFile, _redirect, settings) =>
        literals.map((literal) => resolveModule(literal.text, containingFile, settings, cache, fallbackEntry)),
    };
    return ts.createLanguageService(host, registry);
  }

  const resolveModule = (
    specifier: string,
    containingFile: string,
    settings: ts.CompilerOptions,
    cache: ts.ModuleResolutionCache,
    fallbackEntry: () => string | undefined,
  ): ts.ResolvedModuleWithFailedLookupLocations => {
    // `.whip` imports resolve to shadows, so importers always see the current props (decision 0053).
    if (specifier.endsWith(".whip") && /^\.{0,2}\//.test(specifier)) {
      const target = canonical(normalize(`${dirname(containingFile)}/${specifier}`));
      if (text(target) !== undefined) {
        return {
          resolvedModule: {
            resolvedFileName: `${target}${SHADOW_SUFFIX}`,
            extension: ts.Extension.Ts,
            isExternalLibraryImport: false,
          },
        };
      }
    }
    const resolved = ts.resolveModuleName(specifier, containingFile, settings, ts.sys, cache);
    if (resolved.resolvedModule !== undefined || whipOf(containingFile) === null) return resolved;
    const entry = fallbackEntry();
    if (entry === undefined) return resolved;
    if (specifier === "whippet-lang")
      return { resolvedModule: { resolvedFileName: entry, extension: ts.Extension.Ts } };
    return ts.resolveModuleName(specifier, entry, settings, ts.sys, cache);
  };

  function owner(path: string): Project {
    return projectFor(path).project;
  }

  function projectFor(path: string): ProjectEntry {
    const dir = dirname(path);
    const config = ts.findConfigFile(dir, (name) => ts.sys.fileExists(name));
    const key = config === undefined ? `dir:${dir}` : canonical(normalize(config));
    const found = projects.get(key);
    if (found !== undefined) return found;
    const project =
      config === undefined
        ? loadProject({ cwd: dir, paths: [] })
        : loadProject({ cwd: dirname(config), project: config, paths: [] });
    const fixed: Project = { ...project, rootDir: canonical(project.rootDir) };
    const entry: ProjectEntry = { project: fixed, service: createService(fixed) };
    projects.set(key, entry);
    return entry;
  }

  return {
    open(path, content, version) {
      documents.set(path, { text: content, version });
      generation += 1;
    },
    close(path) {
      documents.delete(path);
      diskVersions.set(path, (diskVersions.get(path) ?? 0) + 1);
      generation += 1;
    },
    changed(path, created) {
      diskVersions.set(path, (diskVersions.get(path) ?? 0) + 1);
      generation += 1;
      // The file list of a project comes from its config; a new, deleted or changed config means loading again.
      if (created || path.endsWith(".json")) {
        for (const entry of projects.values()) entry.service.dispose();
        projects.clear();
        shadows.clear();
      }
    },
    text,
    whip(path) {
      const entry = projectFor(path);
      if (shadowFile(path, entry.project.rootDir) === undefined) return undefined;
      return shadows.get(path)?.state;
    },
    whipOf,
  };
}
