/**
 * Every page with route parameters, in every language, for `prerender.routes`. The crawl would find most of them
 * through links, but listing them makes a static build fail loudly when one stops answering.
 */
import { staticEdition } from "./edition";
import { articles, authors, LOCALES, paginate, pathIn, tagCounts } from "./magazine";

/**
 * The paths of every article, author, tag and list page, in every language.
 *
 * @example
 * ```ts
 * (await prerenderPaths()).includes("/fr/articles/kiln"); // true
 * ```
 */
export async function prerenderPaths(): Promise<string[]> {
  const paths: string[] = [];
  for (const locale of LOCALES) {
    const list = await articles(locale);
    const add = (path: string): void => {
      paths.push(pathIn(locale, path));
    };
    for (const found of list) add(`/articles/${found.slug}`);
    for (const found of await authors(locale)) add(`/authors/${found.slug}`);
    const pages = paginate(list, 1)?.count ?? 1;
    for (let page = 2; page <= pages; page++) add(`/page/${String(page)}`);
    for (const { tag } of tagCounts(list)) add(`/tags/${tag}`);
    // The feeds and the search index of server/feeds.ts, written as files next to the pages (decision 0911). The
    // static edition has no such routes; scripts/static-files.ts writes the files after its build.
    if (!staticEdition) for (const file of ["/feed.xml", "/atom.xml", "/search.json"]) add(file);
  }
  return paths;
}
