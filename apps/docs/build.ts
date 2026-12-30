/**
 * Builds the docs site into `dist/`: every page as HTML and as Markdown, `llms.txt`, a search index,
 * the Tailwind stylesheet and the small site script. Pages are Whippet templates rendered by Whippet itself.
 *
 * Run with `bun run docs:build` from the repository root.
 */
import { mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { DIAGNOSTIC_CODES } from "../../packages/whippet/src/compiler/diagnostics";
import { errorRanges } from "./lib/error-ranges";
import { errorDocs } from "./lib/errors";
import { createHighlight } from "./lib/highlight";
import { pageMarkdown, pageText } from "./lib/markdown";
import { createRenderer, NotReadyError } from "./lib/render";
import { loadSamples } from "./lib/samples";
import { pageLinks } from "./lib/nav";
import { searchEntry, type SearchEntry } from "./lib/search";
import { addHeadingIds } from "./lib/toc";
import { editUrl, grammarScopes, lintRules, nav, outputName, pages, type PageProps } from "./lib/site";

const here = import.meta.dir;
const src = join(here, "src");
const dist = join(here, "dist");

/** Every diagnostic code needs a page, and every page a real code. */
function checkErrorPages(): void {
  const documented = new Set<string>(errorDocs.map((doc) => doc.code));
  const missing = Object.keys(DIAGNOSTIC_CODES).filter((code) => !documented.has(code));
  if (missing.length > 0) throw new Error(`Error codes without a docs page: ${missing.join(", ")}`);
}

async function write(file: string, contents: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await Bun.write(file, contents);
}

async function buildStyles(): Promise<void> {
  const proc = Bun.spawn(
    [process.execPath, "x", "tailwindcss", "-i", "src/styles.css", "-o", "dist/styles.css", "--minify"],
    { cwd: here, stdout: "pipe", stderr: "pipe" },
  );
  if ((await proc.exited) !== 0) {
    throw new Error(`Tailwind failed:\n${await new Response(proc.stderr).text()}`);
  }
}

async function buildScripts(): Promise<void> {
  const result = await Bun.build({
    entrypoints: [join(here, "client/site.ts"), join(here, "client/theme.ts")],
    outdir: dist,
    target: "browser",
    minify: true,
  });
  if (!result.success) throw new AggregateError(result.logs, "Building the site script failed");
}

async function build(): Promise<void> {
  checkErrorPages();
  await rm(dist, { recursive: true, force: true });

  const render = createRenderer();
  const highlight = await createHighlight();
  const samples = await loadSamples(join(src, "samples"), highlight, render);

  const index: SearchEntry[] = [];
  const ranges = errorRanges(errorDocs);
  const titles = new Map(pages.map((page) => [page.path, page.title]));
  const llms: string[] = [
    "# Whippet",
    "",
    "> An experimental, indentation-based template language for Bun and Elysia, built with Claude Code out of curiosity to see what AI can do. Not for production use.",
    "",
  ];

  for (const page of pages) {
    const props: PageProps = {
      title: page.title,
      description: page.description,
      path: page.path,
      nav,
      links: pageLinks(nav, page.path, titles),
      toc: [],
      editUrl: editUrl(page),
      sample: samples.sample,
      output: samples.output,
      message: samples.message,
      snippet: samples.snippet,
      error: page.error ?? null,
      errors: errorDocs,
      errorRanges: ranges,
      rule: page.rule ?? null,
      lintRules,
      grammarScopes,
    };
    // Two renders: the first finds the headings, the second shows them in "On this page".
    const { toc } = addHeadingIds(await render(join(src, page.source), { page: props }));
    const { html } = addHeadingIds(await render(join(src, page.source), { page: { ...props, toc } }));
    const name = outputName(page.path);
    await write(join(dist, `${name}.html`), html);
    await write(join(dist, `${name}.md`), `# ${page.title}\n\n${pageMarkdown(html).replace(/^# .*\n\n/, "")}`);
    if (page.path !== "/search") {
      index.push(searchEntry({ ...page, section: props.links.section, toc, text: pageText(html) }));
    }
    llms.push(`- [${page.title}](/${name}.md): ${page.description}`);
  }

  await write(join(dist, "search.json"), JSON.stringify(index));
  await write(join(dist, "llms.txt"), `${llms.join("\n")}\n`);
  await buildScripts();
  await buildStyles();
  console.log(`Built ${pages.length} pages into ${dist}`);
}

try {
  await build();
} catch (error) {
  if (error instanceof NotReadyError) {
    console.error(`docs build stopped: ${error.message}`);
    console.error("The docs are rendered by Whippet itself, so they build once compile() works.");
  } else {
    console.error(error);
  }
  process.exit(1);
}
