/**
 * What the site offers besides its HTML pages: a Markdown copy of every page ("View as Markdown"), `llms.txt`
 * listing them, and `search.json` for the search box (decision 0086). All three are made from the rendered pages,
 * so they say exactly what the pages say.
 */
import { pageMarkdown, pageText } from "./markdown";
import { pageLinks, type NavSection } from "./nav";
import { searchEntry, type SearchEntry } from "./search";
import { markdownPath, type SitePage } from "./site";
import { headingsIn } from "./toc";

const LLMS_INTRO = [
  "# Whippet",
  "",
  "> An experimental, indentation-based template language for Bun and Elysia, built with Claude Code out of curiosity to see what AI can do. Not for production use.",
  "",
];

/**
 * Pages in reading order: home, the sidebar from top to bottom (each page followed by its nested pages), then
 * the pages outside the sidebar.
 *
 * @example
 * readingOrder(pages, nav)[0]?.path; // "/"
 */
export function readingOrder(pages: readonly SitePage[], nav: readonly NavSection[]): SitePage[] {
  const paths = ["/"];
  for (const section of nav) {
    for (const item of section.items) {
      paths.push(item.path);
      for (const group of item.groups ?? []) paths.push(...group.items.map((child) => child.path));
    }
  }
  const byPath = new Map(pages.map((page) => [page.path, page]));
  const ordered = paths.flatMap((path) => byPath.get(path) ?? []);
  return [...ordered, ...pages.filter((page) => !paths.includes(page.path))];
}

/**
 * The extra files, by path relative to the site root (`guides/layouts.md`, `search.json`, `llms.txt`).
 *
 * @example
 * const files = await siteOutputs(pages, nav, (path) => readBuiltPage(path));
 */
export async function siteOutputs(
  pages: readonly SitePage[],
  nav: readonly NavSection[],
  htmlOf: (path: string) => Promise<string>,
): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  const index: SearchEntry[] = [];
  const llms = [...LLMS_INTRO];
  const titles = new Map(pages.map((page) => [page.path, page.title]));
  for (const page of readingOrder(pages, nav)) {
    const html = await htmlOf(page.path);
    const markdown = markdownPath(page.path);
    files.set(markdown.slice(1), `# ${page.title}\n\n${pageMarkdown(html).replace(/^# .*\n\n/, "")}`);
    if (page.path !== "/search") {
      const { section } = pageLinks(nav, page.path, titles);
      index.push(searchEntry({ ...page, section, toc: headingsIn(html), text: pageText(html) }));
    }
    llms.push(`- [${page.title}](${markdown}): ${page.description}`);
  }
  files.set("search.json", JSON.stringify(index));
  files.set("llms.txt", `${llms.join("\n")}\n`);
  return files;
}
