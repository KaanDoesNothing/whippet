import { defineConfig } from "whippet-lang/config";
import { importFromDocs } from "./lib/paths";

// The docs site is a Whippet project like any other (decision 0281): Markdown content, a few .whip pages, Tailwind,
// and `whippet build --static` prerendering every page into dist/public with its stylesheet, ready for any static
// host (decisions 0165 and 0302). Shiki is imported at runtime, not bundled:
// it highlights Markdown fences while the build compiles them, and the samples while the pages prerender.
const { sharedHighlight } = await importFromDocs<typeof import("./lib/highlight")>("lib/highlight.ts");
const highlight = await sharedHighlight();

export default defineConfig({
  // The site has no sessions and no live components, so the key signs nothing; the plugin still needs one
  // (decision 0281). A fresh one per process keeps a secret out of the repository.
  secret: Bun.env.WHIPPET_SECRET ?? crypto.randomUUID() + crypto.randomUUID(),
  markdown: { highlight },
  // app/styles.css starts with `@import "tailwindcss"` and adds the site's theme (decisions 0041 and 0154).
  tailwind: { input: "app/styles.css" },
  // Light and dark without a flash (decision 0464): a `dark` class on <html>, under the key the site always used.
  colorMode: { storageKey: "whippet-docs-theme" },
  // Canonical links, Open Graph URLs and sitemap.xml use the public address: WHIPPET_DOCS_URL when set, else the
  // production domain Vercel gives every build, previews included, so they never point at a preview (decision 0491).
  site: {
    url:
      Bun.env.WHIPPET_DOCS_URL ??
      (Bun.env.VERCEL_PROJECT_PRODUCTION_URL === undefined
        ? "http://localhost:4321"
        : `https://${Bun.env.VERCEL_PROJECT_PRODUCTION_URL}`),
  },
  prerender: {
    // Every page is linked from the sidebar, so crawling finds them all; listing them as well makes a page that
    // fails to render an error rather than a warning.
    routes: async () => {
      // Imported here, not at the top: the build reads this config too, and needs none of it.
      const { appPages } = await import("./lib/site");
      return (await appPages()).map((page) => page.path);
    },
  },
});
