/**
 * The last step of `bun run docs:build`, after `whippet build --prerender` wrote every page to `dist/public`:
 * checks that every page was written and that every link between pages (and every `#fragment`) leads somewhere,
 * then writes the Markdown copies, `llms.txt` and `search.json` next to the pages, and precompresses them like the
 * build does (decision 0254).
 */
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { loadCollection } from "whippet-lang/content";
import { precompressDir } from "../../../packages/whippet/src/cli/precompress";
import { siteOutputs } from "./outputs";
import { DOCS_ROOT } from "./paths";
import { siteNav, sitePages, type SitePage } from "./site";

const PUBLIC = join(DOCS_ROOT, "dist/public");

/** Where `whippet build` wrote the page at `path` (decision 0165). */
export const builtFile = (root: string, path: string) =>
  path === "/" ? join(root, "index.html") : join(root, ...path.slice(1).split("/"), "index.html");

/** Every `href` and `id` of a page; only `<main>` and the frame's own links matter, so the whole page is read. */
function linksAndIds(html: string): { hrefs: string[]; ids: Set<string> } {
  const hrefs = [...html.matchAll(/<a\s[^>]*?href="([^"]*)"/g)].map((match) => match[1] ?? "");
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1] ?? ""));
  return { hrefs, ids };
}

/**
 * Problems with the links of the built site: a same-site link to a page or file that does not exist, or to a
 * fragment its page does not have.
 *
 * @example
 * checkLinks(pages, htmlByPath, (file) => existsSync(join(PUBLIC, file))); // []
 */
export function checkLinks(
  pages: readonly SitePage[],
  html: ReadonlyMap<string, string>,
  fileExists: (path: string) => boolean,
): string[] {
  const parsed = new Map([...html].map(([path, page]) => [path, linksAndIds(page)]));
  const problems: string[] = [];
  for (const page of pages) {
    for (const href of parsed.get(page.path)?.hrefs ?? []) {
      if (!href.startsWith("/") && !href.startsWith("#")) continue;
      if (href.startsWith("//")) continue;
      const url = new URL(href, `http://site${page.path}`);
      const target = url.pathname;
      const known = parsed.get(target);
      if (known === undefined) {
        if (!fileExists(target)) problems.push(`${page.path}: link to ${href}, which is not a page or a file`);
        continue;
      }
      const fragment = decodeURIComponent(url.hash.slice(1));
      if (fragment !== "" && !known.ids.has(fragment)) {
        problems.push(`${page.path}: link to ${href}, but ${target} has no id "${fragment}"`);
      }
    }
  }
  return problems;
}

async function main(): Promise<void> {
  const pages = await sitePages(() => loadCollection(join(DOCS_ROOT, "app/content"), "docs"));
  const nav = siteNav(pages);
  const html = new Map<string, string>();
  const missing: string[] = [];
  for (const page of pages) {
    const file = builtFile(PUBLIC, page.path);
    if (existsSync(file)) html.set(page.path, await Bun.file(file).text());
    else missing.push(page.path);
  }
  if (missing.length > 0) throw new Error(`whippet build did not write these pages: ${missing.join(", ")}`);

  const files = await siteOutputs(pages, nav, (path) => Promise.resolve(html.get(path) ?? ""));
  for (const [name, text] of files) {
    const file = join(PUBLIC, name);
    await mkdir(dirname(file), { recursive: true });
    await Bun.write(file, text);
  }
  const problems = checkLinks(pages, html, (path) => existsSync(join(PUBLIC, path)));
  if (problems.length > 0) throw new Error(`Broken links in the built docs:\n${problems.join("\n")}`);
  // Again over the whole folder: the variants of existing files are rewritten unchanged, and the new files get theirs.
  await precompressDir(PUBLIC);
  console.log(`docs: ${String(pages.length)} pages, their Markdown copies, llms.txt and search.json in dist/public`);
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
