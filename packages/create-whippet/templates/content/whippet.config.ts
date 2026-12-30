import { defineConfig } from "whippet-lang/config";
import { content } from "whippet-lang/content";
import { post } from "./app/blog";

export default defineConfig({
  // At least 32 random bytes. create-whippet wrote one into .env, which Bun loads and git ignores.
  secret: Bun.env.WHIPPET_SECRET ?? "",
  // `true` adds Tailwind CSS to every page (needs tailwindcss, @tailwindcss/postcss and postcss).
  tailwind: false,
  content: {
    // Markdown files in app/content/blog, newest first.
    collections: { blog: { schema: post, sort: "date" } },
  },
  // `whippet build` writes every page as a static HTML file under dist/public. The blog index links to every
  // post, so the posts are found by crawling; `routes` also lists them, in case a post is not linked yet.
  prerender: {
    routes: async () => (await content("blog")).map((entry) => `/blog/${entry.slug}`),
  },
});
