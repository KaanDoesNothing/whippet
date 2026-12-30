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
import { compileMarkdown } from "../../../packages/whippet/src/compiler/markdown";
import { DIAGNOSTIC_CODES } from "../../../packages/whippet/src/compiler/diagnostics";
import { errorDocs } from "./errors";
import { sharedHighlight, type Highlight } from "./highlight";
import { DOCS_ROOT } from "./paths";
import { compileFile, createRenderer, describe, type Renderer } from "./render";
import { typecheckSamples } from "./typecheck";

export interface Samples {
  /** Highlighted source of a sample. */
  readonly sample: (name: string) => string;
  /** Highlighted HTML a sample renders to. */
  readonly output: (name: string) => string;
  /** The compiler's diagnostics for a sample, one per line, exactly as the compiler printed them. */
  readonly message: (name: string) => string;
  /**
   * Highlighted source of a non-template file, such as `start/server.ts`, or of any file of the example projects,
   * such as `examples/site/app/server.ts`. TypeScript files under `framework/` are type-checked; others are not.
   */
  readonly snippet: (file: string) => string;
}

const LANGUAGES: Readonly<Record<string, string>> = {
  ts: "typescript",
  toml: "toml",
  sh: "bash",
  html: "html",
  json: "json",
  txt: "text",
  md: "markdown",
  css: "css",
};

interface Checked {
  readonly source: string;
  readonly messages: string;
  readonly output: string | null;
  /** Shiki language of the source; `whip` unless the sample is a Markdown file. */
  readonly lang?: string;
}

/**
 * Markdown error samples (`errors/WHIP6nnn.md` and `.fixed.md`): the first must report its code, the fixed one
 * nothing at all, since the Markdown codes include warnings. They are compiled with the site's highlighter, so
 * an unknown fence language fails as it would in a real build.
 */
async function checkMarkdownSamples(
  dir: string,
  highlight: Highlight,
  checked: Map<string, Checked>,
  problems: string[],
): Promise<void> {
  for await (const file of new Bun.Glob("errors/*.md").scan({ cwd: dir })) {
    const name = file.replaceAll("\\", "/").replace(/\.md$/, "");
    const path = join(dir, file);
    const source = await Bun.file(path).text();
    const display = relative(join(dir, "../../../.."), path).replaceAll("\\", "/");
    const { diagnostics } = compileMarkdown(source, { filename: display, id: display, highlight });
    const messages = diagnostics.map((d) => describe(source, path, d)).join("\n\n");
    const expected = /^errors\/(WHIP\d{4})$/.exec(name)?.[1];
    if (expected !== undefined && !diagnostics.some((d) => d.code === expected)) {
      problems.push(`${display}: expected ${expected}, compiler reported ${messages || "nothing"}`);
    } else if (expected === undefined && diagnostics.length > 0) {
      problems.push(`${display}: expected nothing, compiler reported\n${messages}`);
    }
    checked.set(name, { source, messages, output: null, lang: "markdown" });
  }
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
    // `framework/` holds pages and layouts, which only the router can render (their `@route` needs a request).
    const output = name.startsWith("errors/") || name.startsWith("framework/") ? null : await render(path, {});
    checked.set(name, { source, messages, output });
  }
  await checkMarkdownSamples(dir, highlight, checked, problems);

  const snippets = new Map<string, string>();
  // Markdown files outside `errors/` are pages and content of the framework sample project, shown as they are.
  for await (const file of new Bun.Glob("**/*.{ts,toml,sh,html,json,txt,md}").scan({ cwd: dir })) {
    const name = file.replaceAll("\\", "/");
    const lang = LANGUAGES[name.slice(name.lastIndexOf(".") + 1)] ?? "text";
    snippets.set(name, highlight(await Bun.file(join(dir, file)).text(), lang));
  }
  // The example projects are type-checked and tested by the repository's own checks, so pages quote them as they
  // are, under `examples/...`, rather than keeping copies that could drift.
  const examples = join(dir, "../../../../examples");
  for await (const file of new Bun.Glob("*/**/*.{ts,toml,whip,css}").scan({ cwd: examples })) {
    const name = `examples/${file.replaceAll("\\", "/")}`;
    if (/\/(?:node_modules|dist|\.whippet|\.dist-build)\//.test(name)) continue;
    const ext = name.slice(name.lastIndexOf(".") + 1);
    snippets.set(
      name,
      highlight(await Bun.file(join(examples, file)).text(), ext === "whip" ? "whip" : (LANGUAGES[ext] ?? "text")),
    );
  }

  if (problems.length > 0) throw new Error(`Docs samples disagree with the compiler:\n${problems.join("\n")}`);

  const get = (name: string): Checked => {
    const found = checked.get(name);
    if (!found) throw new Error(`A page refers to a missing sample: src/samples/${name}.whip`);
    return found;
  };
  return {
    sample: (name) => highlight(get(name).source, get(name).lang ?? "whip"),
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

/** Every diagnostic code needs an error page, and every error page a real code. */
function checkErrorPages(): void {
  const documented = new Set<string>(errorDocs.map((doc) => doc.code));
  const missing = Object.keys(DIAGNOSTIC_CODES).filter((code) => !documented.has(code));
  if (missing.length > 0) throw new Error(`Error codes without a docs page: ${missing.join(", ")}`);
}

/**
 * The docs' samples, checked against the compiler and `whippet check`, with the site's highlighter. Throws, naming
 * every sample that disagrees, so a page that shows one fails to prerender and the build stops.
 *
 * @example
 * const samples = await docsSamples();
 * samples.sample("start/Hello"); // highlighted HTML
 */
export async function docsSamples(): Promise<Samples> {
  checkErrorPages();
  return loadSamples(join(DOCS_ROOT, "src/samples"), await sharedHighlight(), createRenderer());
}
