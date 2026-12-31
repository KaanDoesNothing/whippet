// whippet.config.ts
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  site: {
    url: "https://example.com",
    robots: {
      rules: [
        { userAgent: "*", disallow: ["/admin", "/api/"] },
        { userAgent: ["GPTBot", "CCBot"], disallow: ["/"] },
      ],
      // Default: only when NODE_ENV is production.
      indexable: Bun.env.DEPLOY_ENV === "live",
    },
  },
});
