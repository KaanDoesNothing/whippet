/**
 * `whippet check` and `whippet types` as functions: type-check `.whip` files and the TypeScript around them,
 * and write `.d.whip.ts` declarations for TypeScript importers.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import ts from "typescript";
import { analyze } from "../compiler/analyze";
import type { Diagnostic } from "../compiler/diagnostics";
import { parse } from "../compiler/parser";
import { declaration } from "../compiler/shadow";
import { mapShadowDiagnostic, mapTsDiagnostic } from "./diagnostics";
import { createShadowHost, createShadowStore, shadowPath, type ShadowFile } from "./host";
import { loadProject, type Project, type ProjectOptions } from "./project";

export { loadProject, type Project, type ProjectOptions };

/** The problems of one file. */
export interface FileReport {
  /** Absolute path with forward slashes. */
  readonly path: string;
  readonly source: string;
  /** Sorted by position. */
  readonly diagnostics: readonly Diagnostic[];
}

/** Result of {@link check}. */
export interface CheckResult {
  readonly project: Project;
  /** Every checked file that has problems. */
  readonly files: readonly FileReport[];
  /** Problems without a position, such as an invalid compiler option, already formatted. */
  readonly global: readonly string[];
  /** Number of `.whip` files checked. */
  readonly checked: number;
  readonly errors: number;
  readonly warnings: number;
}

// "No inputs were found": a project of only `.whip` files is fine.
const NO_INPUTS = 18003;

function sorted(diagnostics: readonly Diagnostic[]): Diagnostic[] {
  return [...diagnostics].sort((a, b) => a.span.start.offset - b.span.start.offset);
}

// Relative imports of components and Markdown. One of a file that does not exist would resolve to the `*.whip` and
// `*.md` wildcards of whip-modules.d.ts, which TypeScript applies whenever resolution fails, and pass silently.
const RELATIVE_COMPONENT = /^\.{1,2}\/.*\.(?:whip|md)$/;

/** TS2307 for a relative `.whip` or `.md` import whose file is missing (decision 0885). */
function missingImport(containingFile: string, specifier: string, span: Diagnostic["span"]): Diagnostic[] {
  if (!RELATIVE_COMPONENT.test(specifier) || ts.sys.fileExists(resolve(dirname(containingFile), specifier))) return [];
  const message = `Cannot find module '${specifier}' or its corresponding type declarations. (TS2307)`;
  return [{ code: "WHIP5001", severity: "error", message, span }];
}

function whipReport(file: ShadowFile, program: ts.Program): FileReport {
  const missing = file.tree.imports.flatMap((node) => missingImport(file.path, node.source, node.span));
  const own = [...file.parseDiagnostics, ...analyze(file.tree, file.source, file.path), ...missing];
  const sourceFile = program.getSourceFile(shadowPath(file.path));
  // A file that does not parse would only add follow-up type errors.
  const typed =
    sourceFile === undefined || file.parseDiagnostics.some((d) => d.severity === "error")
      ? []
      : [...program.getSyntacticDiagnostics(sourceFile), ...program.getSemanticDiagnostics(sourceFile)]
          .map((d) => mapShadowDiagnostic(d, file))
          .filter((d): d is Diagnostic => d !== null);
  return { path: file.path, source: file.source, diagnostics: sorted([...own, ...typed]) };
}

function tsReport(sourceFile: ts.SourceFile, program: ts.Program): FileReport {
  const diagnostics = [...program.getSyntacticDiagnostics(sourceFile), ...program.getSemanticDiagnostics(sourceFile)];
  const missing = sourceFile.statements.flatMap((statement) => {
    if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) return [];
    const specifier = statement.moduleSpecifier;
    if (specifier === undefined || !ts.isStringLiteral(specifier)) return [];
    const start = specifier.getStart(sourceFile);
    const at = {
      start: ts.getLineAndCharacterOfPosition(sourceFile, start),
      end: ts.getLineAndCharacterOfPosition(sourceFile, specifier.end),
    };
    const span = {
      start: { line: at.start.line + 1, column: at.start.character + 1, offset: start },
      end: { line: at.end.line + 1, column: at.end.character + 1, offset: specifier.end },
    };
    return missingImport(sourceFile.fileName, specifier.text, span);
  });
  return {
    path: sourceFile.fileName,
    source: sourceFile.text,
    diagnostics: sorted([...diagnostics.map((d) => mapTsDiagnostic(d, sourceFile.text)), ...missing]),
  };
}

function formatGlobal(diagnostic: ts.Diagnostic): string {
  return `error TS${String(diagnostic.code)}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`;
}

/**
 * Type-checks a project: compiler diagnostics and TypeScript errors for each `.whip` file at `.whip`
 * positions, and TypeScript errors in the project's `.ts` files, where `.whip` imports have exact props.
 *
 * @example
 * ```ts
 * const result = check({ cwd: process.cwd(), paths: [] });
 * for (const file of result.files) for (const d of file.diagnostics) console.log(formatDiagnostic(d, file.source, file.path));
 * ```
 */
export function check(options: ProjectOptions): CheckResult {
  const project = loadProject(options);
  const store = createShadowStore((path) => ts.sys.readFile(path), project.rootDir);
  const host = createShadowHost(project.options, store);
  const rootNames = [...project.tsFiles, ...project.whipFiles.map(shadowPath)];
  const program = ts.createProgram({ rootNames, options: project.options, host });

  const files: FileReport[] = [];
  for (const path of project.whipFiles) {
    const file = store.get(shadowPath(path));
    if (file !== undefined && project.reported(path)) files.push(whipReport(file, program));
  }
  for (const path of project.tsFiles) {
    const sourceFile = program.getSourceFile(path);
    if (sourceFile !== undefined && project.reported(path)) files.push(tsReport(sourceFile, program));
  }
  const global = [...project.configErrors, ...program.getOptionsDiagnostics(), ...program.getGlobalDiagnostics()]
    .filter((d) => d.code !== NO_INPUTS)
    .map(formatGlobal);
  const all = files.flatMap((file) => file.diagnostics);
  return {
    project,
    files: files.filter((file) => file.diagnostics.length > 0),
    global,
    checked: project.whipFiles.filter(project.reported).length,
    errors: all.filter((d) => d.severity === "error").length + global.length,
    warnings: all.filter((d) => d.severity === "warning").length,
  };
}

/**
 * Where the declaration of a `.whip` file goes: `<root>/.whippet/types/<path>.d.whip.ts`, or `null` for a file
 * outside the project root.
 *
 * @example
 * ```ts
 * declarationPath("C:/app", "C:/app/views/Login.whip"); // "C:/app/.whippet/types/views/Login.d.whip.ts"
 * ```
 */
export function declarationPath(rootDir: string, whipPath: string): string | null {
  if (!whipPath.startsWith(`${rootDir}/`)) return null;
  return `${rootDir}/.whippet/types/${whipPath.slice(rootDir.length + 1).replace(/\.whip$/, ".d.whip.ts")}`;
}

/** Result of {@link writeTypes}. */
export interface TypesResult {
  readonly project: Project;
  /** Declarations written or already up to date. */
  readonly written: readonly string[];
  /** `.whip` files skipped because they are outside the project root. */
  readonly skipped: readonly string[];
  /** Whether `rootDirs` in the config includes `.whippet/types`, which importers need. */
  readonly configured: boolean;
}

/**
 * Writes a `.d.whip.ts` declaration for every `.whip` file of the project into `.whippet/types`, so
 * TypeScript importers get exact props (decision 0051). Files are only rewritten when they change.
 *
 * @example
 * ```ts
 * writeTypes(loadProject({ cwd: process.cwd(), paths: [] })).written;
 * // ["C:/app/.whippet/types/views/Login.d.whip.ts"]
 * ```
 */
export function writeTypes(project: Project): TypesResult {
  const written: string[] = [];
  const skipped: string[] = [];
  for (const path of project.whipFiles) {
    const target = declarationPath(project.rootDir, path);
    if (target === null) {
      skipped.push(path);
      continue;
    }
    const filename = path.slice(project.rootDir.length + 1);
    const content = declaration(parse(readFileSync(path, "utf8"), filename).file, { filename });
    let current: string | null = null;
    try {
      current = readFileSync(target, "utf8");
    } catch {
      // Not written yet.
    }
    if (current !== content) {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
    written.push(target);
  }
  return { project, written, skipped, configured: typesConfigured(project) };
}

/**
 * Whether the project's `rootDirs` includes `.whippet/types`.
 *
 * @example
 * ```ts
 * typesConfigured(project); // true with "rootDirs": [".", ".whippet/types"]
 * ```
 */
export function typesConfigured(project: Project): boolean {
  const target = `${project.rootDir}/.whippet/types`;
  return (project.options.rootDirs ?? []).some((dir) => dir.replaceAll("\\", "/").replace(/\/$/, "") === target);
}
