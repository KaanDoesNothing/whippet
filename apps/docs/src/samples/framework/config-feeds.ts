import { defineConfig } from "whippet-lang/config";
import { content } from "whippet-lang/content";
import "./content"; // types content("blog")

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  site: { url: "https://notes.example.com" }, // the feeds' absolute links
  prerender: {
    // Every build writes dist/public/feed.xml and atom.xml, a --static one included.
    routes: async () => ["/feed.xml", "/atom.xml", ...(await content("blog")).map((post) => `/blog/${post.slug}`)],
  },
});
