/**
 * Runs `whippet check` over the docs samples during the build, so examples are type-checked as well as
 * compiled, and the type errors shown on error pages (WHIP5xxx) are the checker's real messages.
 *
 * The samples have their own `src/samples/tsconfig.json`: the repository's config does not include them, and
 * they need only the strict options a new project would have. `src/samples/framework` has its own config with Bun
 * types, for the framework guides, and its TypeScript files are checked as well.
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
  const reports = new Map<string, TypeReport>();
  const tsProblems: string[] = [];
  // `framework/` is a small Whippet project with Bun types: its `.ts` files (config, `app/server.ts`) are shown
  // as snippets, so they are type-checked here too, and an error in one stops the build.
  for (const project of [dir, join(dir, "framework")]) {
    const result = check({ cwd: project, project: join(project, "tsconfig.json"), paths: [project] });
    if (result.global.length > 0) {
      throw new Error(`whippet check failed on the docs samples:\n${result.global.join("\n")}`);
    }
    for (const file of result.files) {
      const name = file.path.slice(root.length + 1);
      // The first run walks every folder; its view of framework/ lacks that project's config.
      if (project === dir && name.startsWith("framework/")) continue;
      if (name.endsWith(".whip")) {
        reports.set(name.replace(/\.whip$/, ""), { diagnostics: file.diagnostics, source: file.source });
      } else {
        for (const d of file.diagnostics) {
          tsProblems.push(
            `src/samples/${name}:${String(d.span.start.line)}:${String(d.span.start.column)} ${d.message}`,
          );
        }
      }
    }
  }
  if (tsProblems.length > 0) throw new Error(`Docs snippets do not type-check:\n${tsProblems.join("\n")}`);
  return reports;
}
