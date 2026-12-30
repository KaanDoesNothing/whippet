// whippet.config.ts
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  site: {
    // The public address: canonical links, og:url and /sitemap.xml use it.
    url: "https://example.com",
    sitemap: { exclude: ["/login", "/admin/*"] },
  },
});
