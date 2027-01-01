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
import { outline } from "../../playground/app/outline";
import { compileFile, createRenderer, describe, parseFile, type Renderer } from "./render";
import { typecheckSamples } from "./typecheck";
import { projectAutoImports } from "../../../packages/whippet/src/auto-imports/manifest";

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
  /** The ES module the compiler generated for a sample, highlighted as TypeScript (decision 0332). */
  readonly compiled: (name: string) => string;
  /** The browser module the compiler generated for a sample with `@client` state or browser code. */
  readonly client: (name: string) => string;
  /** The sample's syntax tree as an indented outline, one node per line. */
  readonly tree: (name: string) => string;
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
  sql: "sql",
  whip: "whip",
};

interface Checked {
  readonly source: string;
  readonly messages: string;
  readonly output: string | null;
  /** The generated server module; absent for Markdown samples and empty for samples with errors. */
  readonly code?: string;
  /** The generated browser module, when the sample has browser code. */
  readonly client?: string;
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
    // With `markdown.emoji` on, as a site that uses shortcodes has it, so WHIP6009 can be shown (decision 0510).
    const { diagnostics } = compileMarkdown(source, { filename: display, id: display, highlight, emoji: true });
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

/**
 * Whether a sample is rendered for its HTML. Pages and live components need a request and the plugin (`@route`
 * reads params, `@server` signs a snapshot), and the framework, tutorial and lint samples are files of projects,
 * shown as they are; every other sample is rendered.
 */
function rendered(name: string, source: string): boolean {
  if (/^(?:errors|framework|tutorial|lint)\//.test(name)) return false;
  return !/^@(?:server|route)\b/m.test(source);
}

const unchecked = new Set(errorDocs.filter((doc) => doc.unchecked !== null).map((doc) => `errors/${doc.code}`));

export async function loadSamples(dir: string, highlight: Highlight, render: Renderer): Promise<Samples> {
  const checked = new Map<string, Checked>();
  const problems: string[] = [];
  // The auto-imports sample needs its table written before the checker reads it, as `whippet check` does.
  await projectAutoImports(join(dir, "auto-imports"));
  const types = typecheckSamples(dir);

  for await (const file of new Bun.Glob("**/*.whip").scan({ cwd: dir })) {
    const name = file.replaceAll("\\", "/").replace(/\.whip$/, "");
    const path = join(dir, file);
    const source = await Bun.file(path).text();
    const display = relative(join(dir, "../../../.."), path).replaceAll("\\", "/");
    const result = compileFile(source, path);
    const compiled = result.diagnostics;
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
      // Some codes are warnings (WHIP3031), so any diagnostic with the expected code counts.
      if (!unchecked.has(name) && !diagnostics.some((d) => d.code === expected)) {
        problems.push(`${display}: expected ${expected}, compiler reported ${messages || "nothing"}`);
      }
      checked.set(name, { source, messages, output: null });
      continue;
    }
    // The invalid example of a lint rule may also be a compile error (a duplicate attribute is both); ESLint checks
    // it instead, in lib/lint-examples.ts.
    if (/^lint\/.+\.invalid$/.test(name)) {
      checked.set(name, { source, messages, output: null });
      continue;
    }
    if (errors.length > 0) {
      problems.push(`${display}: expected no errors, compiler reported\n${messages}`);
      continue;
    }
    const output = rendered(name, source) ? await render(path, {}) : null;
    checked.set(name, {
      source,
      messages,
      output,
      code: result.code,
      ...(result.client === undefined ? {} : { client: result.client }),
    });
  }
  await checkMarkdownSamples(dir, highlight, checked, problems);

  const snippets = new Map<string, string>();
  // Markdown files outside `errors/` are pages and content of the framework sample project, shown as they are, and
  // `.whip` files (compiled and checked above) are quoted as files of a project too.
  for await (const file of new Bun.Glob("**/*.{ts,toml,sh,html,json,txt,md,sql,whip}").scan({ cwd: dir })) {
    const name = file.replaceAll("\\", "/");
    const lang = LANGUAGES[name.slice(name.lastIndexOf(".") + 1)] ?? "text";
    snippets.set(name, highlight(await Bun.file(join(dir, file)).text(), lang));
  }
  // The example projects are type-checked and tested by the repository's own checks, so pages quote them as they
  // are, under `examples/...`, rather than keeping copies that could drift.
  const examples = join(dir, "../../../../examples");
  for await (const file of new Bun.Glob("*/**/*.{ts,toml,whip,css,md,sql,json}").scan({ cwd: examples })) {
    const name = `examples/${file.replaceAll("\\", "/")}`;
    if (/\/(?:node_modules|dist|\.whippet|\.dist-build)\//.test(name)) continue;
    const ext = name.slice(name.lastIndexOf(".") + 1);
    snippets.set(
      name,
      highlight(await Bun.file(join(examples, file)).text(), ext === "whip" ? "whip" : (LANGUAGES[ext] ?? "text")),
    );
  }

  // The starter's templates, which the tutorial begins from, are quoted as create-whippet writes them: with the
  // project name filled in, here the tutorial's `todo`, rather than the placeholder a reader never sees.
  const templates = join(dir, "../../../../packages/create-whippet/templates");
  for await (const file of new Bun.Glob("**/*.{ts,whip,json,md}").scan({ cwd: templates })) {
    const name = `create-whippet/templates/${file.replaceAll("\\", "/")}`;
    const ext = name.slice(name.lastIndexOf(".") + 1);
    const source = (await Bun.file(join(templates, file)).text()).replaceAll("%APP_NAME%", "todo");
    snippets.set(name, highlight(source, ext === "whip" ? "whip" : (LANGUAGES[ext] ?? "text")));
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
    compiled: (name) => {
      const { code } = get(name);
      if (code === undefined || code === "") throw new Error(`Sample ${name} did not compile, so it has no code`);
      return highlight(code, "typescript");
    },
    client: (name) => {
      const { client } = get(name);
      if (client === undefined) throw new Error(`Sample ${name} has no browser code`);
      return highlight(client, "typescript");
    },
    tree: (name) => highlight(outline(parseFile(get(name).source, join(dir, `${name}.whip`)).file), "text"),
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
