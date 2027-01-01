// app/server.ts
import { defineServer } from "whippet-lang/app";
import { content, feed, FEED_TYPES, renderEntry } from "whippet-lang/content";
import "./content"; // types content("blog")

/** The newest posts, RSS at /feed.xml and Atom at /atom.xml; both paths are in prerender.routes. */
async function blogFeed(format: "rss" | "atom"): Promise<Response> {
  const posts = (await content("blog")).filter((post) => post.data.draft !== true);
  const xml = await feed(posts, {
    format,
    title: "Field notes",
    description: "Short notes from the field.",
    path: format === "rss" ? "/feed.xml" : "/atom.xml", // the feed's own address
    link: "/blog",
    language: "en",
    author: "Ada Lovelace",
    limit: 20,
    item: async (post) => ({
      title: post.data.title,
      link: `/blog/${post.slug}`, // made absolute with site.url
      date: post.data.date,
      content: await renderEntry(post), // the whole post; optional
    }),
  });
  return new Response(xml, { headers: { "content-type": FEED_TYPES[format] } });
}

export default defineServer((app) =>
  app.get("/feed.xml", () => blogFeed("rss")).get("/atom.xml", () => blogFeed("atom")),
);
