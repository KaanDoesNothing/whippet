/**
 * The feeds and the search index, per language. They are not pages (they answer XML and JSON), so they are
 * Elysia routes; `prerender.routes` lists them too, so a prerendered build writes them as files (decision 0911).
 */
import { Elysia } from "elysia";
import { atomFeed, rssFeed, searchIndex } from "../app/feeds";
import { LOCALES, pathIn } from "../app/magazine";

const headers = (type: string) => ({
  "content-type": `${type}; charset=utf-8`,
  "cache-control": "public, max-age=300",
});

/**
 * `/feed.xml`, `/atom.xml` and `/search.json`, and the same under `/fr`.
 *
 * @example
 * ```ts
 * new Elysia().use(feedRoutes());
 * ```
 */
export function feedRoutes(): Elysia {
  const app = new Elysia({ name: "magazine-feeds" });
  for (const locale of LOCALES) {
    app
      .get(
        pathIn(locale, "/feed.xml"),
        async () => new Response(await rssFeed(locale), { headers: headers("application/rss+xml") }),
      )
      .get(
        pathIn(locale, "/atom.xml"),
        async () => new Response(await atomFeed(locale), { headers: headers("application/atom+xml") }),
      )
      .get(pathIn(locale, "/search.json"), async () =>
        Response.json(await searchIndex(locale), { headers: headers("application/json") }),
      );
  }
  return app;
}
