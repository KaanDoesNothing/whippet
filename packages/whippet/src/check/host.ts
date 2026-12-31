/**
 * A TypeScript compiler host that sees every `.whip` file as its shadow module, named `<file>.whip.ts`.
 * Shadows exist only in memory; `.whip` imports resolve to them before normal resolution runs, so the
 * checker always uses the current templates and never a stale generated declaration (decision 0053).
 */
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import type { File } from "../compiler/ast";
import type { Diagnostic } from "../compiler/diagnostics";
import { parse } from "../compiler/parser";
import { shadow, type ShadowResult } from "../compiler/shadow";
import { shadowImports } from "../auto-imports/inject";
import { tableForFile } from "../auto-imports/manifest";
import { normalize } from "./project";

/** A `.whip` file and its shadow. */
export interface ShadowFile {
  /** Absolute path of the `.whip` file, with forward slashes. */
  readonly path: string;
  readonly source: string;
  /** Parser diagnostics. With errors here, type errors in the shadow are not reported. */
  readonly parseDiagnostics: readonly Diagnostic[];
  /** The syntax tree, complete enough to walk even with parse errors. */
  readonly tree: File;
  readonly shadow: ShadowResult;
}

/** Shadows by shadow path (`<file>.whip.ts`), created on first use. */
export interface ShadowStore {
  readonly get: (shadowPath: string) => ShadowFile | undefined;
}

const SHADOW_SUFFIX = ".ts";
// Shadows import `whippet-lang` and `elysia`. When the project cannot resolve them (a project inside this
// repository, or a broken install), they resolve from this package instead.
const PACKAGE_FILE = fileURLToPath(new URL("../index.ts", import.meta.url)).replaceAll("\\", "/");

/**
 * The shadow path of a `.whip` file.
 *
 * @example
 * ```ts
 * shadowPath("C:/app/views/Login.whip"); // "C:/app/views/Login.whip.ts"
 * ```
 */
export function shadowPath(whipPath: string): string {
  return `${whipPath}${SHADOW_SUFFIX}`;
}

/**
 * Creates the store of shadows, reading `.whip` files with `readFile`.
 *
 * @example
 * ```ts
 * const store = createShadowStore((path) => ts.sys.readFile(path), "C:/app");
 * store.get("C:/app/views/Login.whip.ts")?.shadow.code;
 * ```
 */
export function createShadowStore(readFile: (path: string) => string | undefined, rootDir: string): ShadowStore {
  const files = new Map<string, ShadowFile | null>();
  return {
    get(path) {
      if (!path.endsWith(`.whip${SHADOW_SUFFIX}`)) return undefined;
      const cached = files.get(path);
      if (cached !== undefined) return cached ?? undefined;
      const whipPath = path.slice(0, -SHADOW_SUFFIX.length);
      const source = readFile(whipPath);
      if (source === undefined) {
        files.set(path, null);
        return undefined;
      }
      const filename = whipPath.startsWith(`${rootDir}/`) ? whipPath.slice(rootDir.length + 1) : whipPath;
      const parsed = parse(source, filename);
      const typed = shadow(parsed.file, source, { filename });
      // Opt-in auto-imports (decision 0447): imports appended after the shadow, so no mapped offset moves.
      const table = tableForFile(whipPath);
      const extra = table === null ? "" : shadowImports(source, whipPath, filename, table);
      const file: ShadowFile = {
        path: whipPath,
        source,
        parseDiagnostics: parsed.diagnostics,
        tree: parsed.file,
        shadow: extra === "" ? typed : { ...typed, code: typed.code + extra },
      };
      files.set(path, file);
      return file;
    },
  };
}

/** A package's `.whip` file (`whippet-lang/ui/Tabs.whip`, decision 0520) through its `exports`, or `null`. */
function resolvePackageWhip(specifier: string, containingFile: string): string | null {
  try {
    return createRequire(containingFile).resolve(specifier);
  } catch {
    return null;
  }
}

function resolveWhip(specifier: string, containingFile: string, store: ShadowStore): ts.ResolvedModuleFull | null {
  if (!specifier.endsWith(".whip")) return null;
  const file = /^\.{0,2}\//.test(specifier)
    ? resolve(dirname(containingFile), specifier)
    : resolvePackageWhip(specifier, containingFile);
  if (file === null) return null;
  const target = shadowPath(normalize(file));
  if (store.get(target) === undefined) return null;
  return { resolvedFileName: target, extension: ts.Extension.Ts, isExternalLibraryImport: false };
}

// TypeScript's own library files never change while the process runs, and parsing them is most of the
// cost of a small check. Keyed by path and options, as TypeScript itself does in its document registry.
const libraries = new Map<string, ts.SourceFile | undefined>();
const LIBRARY = /\/typescript\/lib\/lib\.[\w.]+\.d\.ts$/;

function cachedLibrary(
  fileName: string,
  version: ts.ScriptTarget | ts.CreateSourceFileOptions,
  load: () => ts.SourceFile | undefined,
): ts.SourceFile | undefined {
  if (!LIBRARY.test(fileName)) return load();
  const key = `${fileName}|${JSON.stringify(version)}`;
  if (!libraries.has(key)) libraries.set(key, load());
  return libraries.get(key);
}

/**
 * Wraps a compiler host so shadows are readable files and `.whip` imports resolve to them.
 *
 * @example
 * ```ts
 * const host = createShadowHost(project.options, store);
 * const program = ts.createProgram({ rootNames, options: project.options, host });
 * ```
 */
export function createShadowHost(options: ts.CompilerOptions, store: ShadowStore): ts.CompilerHost {
  const host = ts.createCompilerHost(options, true);
  const cache = ts.createModuleResolutionCache(host.getCurrentDirectory(), (name) => host.getCanonicalFileName(name));
  const getSourceFile = host.getSourceFile.bind(host);
  const fileExists = host.fileExists.bind(host);
  const readFile = host.readFile.bind(host);

  const resolveOne = (specifier: string, containingFile: string): ts.ResolvedModuleWithFailedLookupLocations => {
    const whip = resolveWhip(specifier, containingFile, store);
    if (whip !== null) return { resolvedModule: whip };
    const resolved = ts.resolveModuleName(specifier, containingFile, options, host, cache);
    if (resolved.resolvedModule !== undefined || store.get(containingFile) === undefined) return resolved;
    if (specifier === "whippet-lang") {
      return { resolvedModule: { resolvedFileName: PACKAGE_FILE, extension: ts.Extension.Ts } };
    }
    return ts.resolveModuleName(specifier, PACKAGE_FILE, options, host, cache);
  };

  return {
    ...host,
    getSourceFile(fileName, languageVersion, onError, shouldCreate) {
      const file = store.get(fileName);
      if (file === undefined)
        return cachedLibrary(fileName, languageVersion, () =>
          getSourceFile(fileName, languageVersion, onError, shouldCreate),
        );
      return ts.createSourceFile(fileName, file.shadow.code, languageVersion, true, ts.ScriptKind.TS);
    },
    fileExists: (fileName) => store.get(fileName) !== undefined || fileExists(fileName),
    readFile: (fileName) => store.get(fileName)?.shadow.code ?? readFile(fileName),
    resolveModuleNameLiterals: (literals, containingFile) =>
      literals.map((literal) => resolveOne(literal.text, containingFile)),
  };
}
