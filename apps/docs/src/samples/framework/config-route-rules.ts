// whippet.config.ts
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  routeRules: {
    // Cached for 10 minutes, then served stale while a fresh copy renders.
    "/blog/**": { swr: "10m" },
    // Regenerated at most once an hour.
    "/products/**": { isr: 3600 },
    // Static HTML from whippet build.
    "/docs/**": { prerender: true },
    // Headers for a folder.
    "/admin/**": { headers: { "x-robots-tag": "noindex" } },
    // A moved page, and a moved folder that keeps the rest of the path.
    "/old": { redirect: { to: "/new", status: 301 } },
    "/manual/**": { redirect: "/docs/**" },
    // Other sites may read the API.
    "/api/**": { cors: true },
    // A finer rule wins over a broader one.
    "/blog/drafts/**": { cache: false },
  },
});
