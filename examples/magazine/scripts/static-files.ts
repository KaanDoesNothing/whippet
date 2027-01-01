/**
 * Writes the feeds and the search index into the static edition's `dist/public` after `whippet build --static`,
 * which cannot have the routes that answer them (finding 1 of decision 0910). The same functions answer the
 * routes of the full edition, so both editions serve the same files.
 *
 *   MAGAZINE_STATIC=1 bunx whippet build --static && bun scripts/static-files.ts
 */
import { join } from "node:path";
import { loadConfig } from "whippet-lang/config";

const root = join(import.meta.dir, "..");
// Gives content() the collections' schemas and siteUrl() the site's address (decision 0912), as inside the app.
await loadConfig(root);
const { atomFeed, rssFeed, searchIndex } = await import("../app/feeds");
const { LOCALES, pathIn } = await import("../app/magazine");

const out = join(root, "dist", "public");
for (const locale of LOCALES) {
  const at = (file: string): string => join(out, ...pathIn(locale, file).split("/").filter(Boolean));
  await Bun.write(at("/feed.xml"), await rssFeed(locale));
  await Bun.write(at("/atom.xml"), await atomFeed(locale));
  await Bun.write(at("/search.json"), JSON.stringify(await searchIndex(locale)));
}
console.log(`static-files: wrote the feeds and the search index of ${String(LOCALES.length)} languages.`);
