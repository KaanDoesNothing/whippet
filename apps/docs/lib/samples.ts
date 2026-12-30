/**
 * Code samples shown in the docs. Every `.whip` file under `src/samples` is compiled and type-checked with
 * `whippet check` during the build:
 *
 * - `errors/WHIPnnnn.whip` must report that code (unless its error page says it cannot be checked yet),
 * - every other sample must have no errors, and samples outside `errors/` are also rendered,
 *   so the page can show the HTML they produce.
 *
 * A sample that disagrees with the compiler stops the build; the docs never show unchecked output as real.
 */
import { join, relative } from "node:path";
import type { Highlight } from "./highlight";
import { errorDocs } from "./errors";
import { compileFile, describe, type Renderer } from "./render";
import { typecheckSamples } from "./typecheck";

export interface Samples {
  /** Highlighted source of a sample. */
  readonly sample: (name: string) => string;
  /** Highlighted HTML a sample renders to. */
  readonly output: (name: string) => string;
  /** The compiler's diagnostics for a sample, one per line, exactly as the compiler printed them. */
  readonly message: (name: string) => string;
  /** Highlighted source of a non-template file, such as `start/server.ts`. Not compiled. */
  readonly snippet: (file: string) => string;
}

const LANGUAGES: Readonly<Record<string, string>> = {
  ts: "typescript",
  toml: "toml",
  sh: "bash",
  html: "html",
  json: "json",
  txt: "text",
};

interface Checked {
  readonly source: string;
  readonly messages: string;
  readonly output: string | null;
}

const unchecked = new Set(errorDocs.filter((doc) => doc.unchecked !== null).map((doc) => `errors/${doc.code}`));

export async function loadSamples(dir: string, highlight: Highlight, render: Renderer): Promise<Samples> {
  const checked = new Map<string, Checked>();
  const problems: string[] = [];
  const types = typecheckSamples(dir);

  for await (const file of new Bun.Glob("**/*.whip").scan({ cwd: dir })) {
    const name = file.replaceAll("\\", "/").replace(/\.whip$/, "");
    const path = join(dir, file);
    const source = await Bun.file(path).text();
    const display = relative(join(dir, "../../../.."), path).replaceAll("\\", "/");
    const compiled = compileFile(source, path).diagnostics;
    // The checker repeats the compiler's diagnostics; keep only what type information adds.
    const seen = new Set(compiled.map((d) => `${d.code}@${String(d.span.start.offset)}`));
    const typed = (types.get(name)?.diagnostics ?? []).filter(
      (d) => !seen.has(`${d.code}@${String(d.span.start.offset)}`),
    );
    const diagnostics = [...compiled, ...typed];
    const messages = diagnostics.map((d) => describe(source, path, d)).join("\n\n");
    const errors = diagnostics.filter((d) => d.severity === "error");
    const expected = /^errors\/(WHIP\d{4})$/.exec(name)?.[1];

    if (expected !== undefined) {
      if (!unchecked.has(name) && !errors.some((d) => d.code === expected)) {
        problems.push(`${display}: expected ${expected}, compiler reported ${messages || "nothing"}`);
      }
      checked.set(name, { source, messages, output: null });
      continue;
    }
    if (errors.length > 0) {
      problems.push(`${display}: expected no errors, compiler reported\n${messages}`);
      continue;
    }
    const output = name.startsWith("errors/") ? null : await render(path, {});
    checked.set(name, { source, messages, output });
  }

  const snippets = new Map<string, string>();
  for await (const file of new Bun.Glob("**/*.{ts,toml,sh,html,json,txt}").scan({ cwd: dir })) {
    const name = file.replaceAll("\\", "/");
    const lang = LANGUAGES[name.slice(name.lastIndexOf(".") + 1)] ?? "text";
    snippets.set(name, highlight(await Bun.file(join(dir, file)).text(), lang));
  }

  if (problems.length > 0) throw new Error(`Docs samples disagree with the compiler:\n${problems.join("\n")}`);

  const get = (name: string): Checked => {
    const found = checked.get(name);
    if (!found) throw new Error(`A page refers to a missing sample: src/samples/${name}.whip`);
    return found;
  };
  return {
    sample: (name) => highlight(get(name).source, "whip"),
    output: (name) => {
      const { output } = get(name);
      if (output === null) throw new Error(`Sample ${name} is not rendered, so it has no output`);
      return highlight(output, "html");
    },
    message: (name) => get(name).messages,
    snippet: (file) => {
      const found = snippets.get(file);
      if (found === undefined) throw new Error(`A page refers to a missing snippet: src/samples/${file}`);
      return found;
    },
  };
}
