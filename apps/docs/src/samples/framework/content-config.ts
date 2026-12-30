import { defineConfig } from "whippet-lang/config";
import { content } from "whippet-lang/content";
import { post } from "./content";

// Any (code, lang) => html function; Shiki's codeToHtml is the usual choice. It runs at build time only.
const highlight = (code: string, lang: string): string =>
  `<pre class="language-${lang}"><code>${Bun.escapeHTML(code)}</code></pre>`;

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  markdown: { highlight }, // allowHtml: false unless a collection turns it on
  content: {
    // dir: "app/content" is the default
    collections: {
      blog: { schema: post }, // sorted by date, newest first
      docs: { sort: "order", order: "asc", allowHtml: true }, // Markdown we wrote ourselves
    },
  },
  prerender: {
    routes: async () => (await content("blog")).map((entry) => `/blog/${entry.slug}`),
    exclude: ["/admin/*"],
  },
});
