/**
 * The feeds and the search index, per language. They are not pages (they answer XML and JSON), so they are
 * Elysia routes; `prerender.routes` lists them too, so every build writes them as files (decision 0911).
 */
import { Elysia } from "elysia";
import { FEED_TYPES } from "whippet-lang/content";
import { searchIndex, storyFeed } from "./feeds";
import { LOCALES, pathIn } from "./magazine";

const headers = (type: string) => ({ "content-type": type, "cache-control": "public, max-age=300" });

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
        async () => new Response(await storyFeed(locale, "rss"), { headers: headers(FEED_TYPES.rss) }),
      )
      .get(
        pathIn(locale, "/atom.xml"),
        async () => new Response(await storyFeed(locale, "atom"), { headers: headers(FEED_TYPES.atom) }),
      )
      .get(pathIn(locale, "/search.json"), async () =>
        Response.json(await searchIndex(locale), { headers: headers("application/json; charset=utf-8") }),
      );
  }
  return app;
}
