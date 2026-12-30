/**
 * Runs `whippet check` over the docs samples during the build, so examples are type-checked as well as
 * compiled, and the type errors shown on error pages (WHIP5xxx) are the checker's real messages.
 *
 * The samples have their own `src/samples/tsconfig.json`: the repository's config does not include them, and
 * they need only the strict options a new project would have.
 */
import { join } from "node:path";
import { check } from "../../../packages/whippet/src/check/index";
import type { Diagnostic } from "whippet-lang/compiler";

/** What the checker said about one sample. */
export interface TypeReport {
  readonly diagnostics: readonly Diagnostic[];
  /** The source the checker read, which messages are formatted against. */
  readonly source: string;
}

/**
 * Type-checks every `.whip` file under `dir` and returns the reports by sample name (`errors/WHIP5002`).
 * Samples without problems are absent. Problems that belong to no file, such as a bad compiler option, throw.
 *
 * @example
 * const reports = typecheckSamples(join(import.meta.dir, "../src/samples"));
 * reports.get("errors/WHIP5002")?.diagnostics[0]?.code; // "WHIP5002"
 */
export function typecheckSamples(dir: string): Map<string, TypeReport> {
  const root = dir.replaceAll("\\", "/");
  const result = check({ cwd: dir, project: join(dir, "tsconfig.json"), paths: [dir] });
  if (result.global.length > 0) {
    throw new Error(`whippet check failed on the docs samples:\n${result.global.join("\n")}`);
  }
  const reports = new Map<string, TypeReport>();
  for (const file of result.files) {
    const name = file.path.slice(root.length + 1).replace(/\.whip$/, "");
    reports.set(name, { diagnostics: file.diagnostics, source: file.source });
  }
  return reports;
}
