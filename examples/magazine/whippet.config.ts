import { defineConfig } from "whippet-lang/config";
import { article, author, page } from "./app/content";
import { staticEdition } from "./app/edition";
import { prerenderPaths } from "./app/paths";

// The Fernwick Review: an invented bilingual magazine. Whippet is an experiment; see README.md.
export default defineConfig({
  // At least 32 random bytes, kept out of the source.
  secret: Bun.env.WHIPPET_SECRET ?? "",
  // Canonical links, og:url, hreflang alternates, /sitemap.xml and the feeds' absolute links.
  site: { url: "https://magazine.example.com", sitemap: { exclude: ["/oops", "/newsletter/*"] }, robots: true },
  // English at /articles/kiln, French at /fr/articles/kiln.
  i18n: { locales: ["en", "fr"], defaultLocale: "en" },
  content: {
    collections: {
      // Newest first; each file lives under its language's folder.
      articles: { schema: article, sort: "date" },
      authors: { schema: author, sort: "name", order: "asc" },
      pages: { schema: page, sort: "title", order: "asc" },
    },
  },
  // Light and dark mode without a flash.
  colorMode: true,
  // A generated 1200 × 630 preview image for every page that loads `og`.
  og: { template: "app/og/Cover.whip", fonts: ["app/og/dejavu-sans-bold.ttf"] },
  // `whippet build` writes every page as a file; `whippet start` serves them without rendering.
  prerender: { routes: prerenderPaths, exclude: ["/oops", "/newsletter/*", "/fr/newsletter/*"] },
  // Messages stay in the outbox (DevTools, Emails) until WHIPPET_EMAIL_TRANSPORT is set.
  email: {
    from: "The Fernwick Review <desk@magazine.example.com>",
    transport: Bun.env.WHIPPET_EMAIL_TRANSPORT ?? "test",
  },
  // Jobs (the emails) in memory under `whippet dev`, in data/whippet.sqlite under `whippet start`.
  jobs: true,
  // The form posts and the feed routes; the static edition has none (app/edition.ts).
  modules: staticEdition ? [] : ["./server/module.ts"],
  // The newsletter list survives restarts.
  // Tests keep it in memory, so they never touch the real list.
  storage: {
    newsletter: { driver: "sqlite", path: Bun.env.NODE_ENV === "test" ? ":memory:" : "data/newsletter.sqlite" },
  },
  health: true,
});
