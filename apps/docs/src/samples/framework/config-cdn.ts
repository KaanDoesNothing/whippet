// whippet.config.ts: cache tags for Cloudflare, purged when posts change
import { defineConfig } from "whippet-lang/config";

const zone = Bun.env.CLOUDFLARE_ZONE_ID ?? "";
const token = Bun.env.CLOUDFLARE_API_TOKEN ?? "";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  routeRules: {
    // Kept by the CDN for an hour; tagged `blog` plus the models each page reads.
    "/blog/**": {
      tags: ["blog"],
      headers: { "cache-control": "public, max-age=0, s-maxage=3600" },
    },
  },
  cdn: {
    headers: ["cache-tag"],
    // Called by invalidate("blog") and after every write to a model, such as db.posts.update(...).
    purge: async (tags) => {
      const response = await fetch(`https://api.cloudflare.com/client/v4/zones/${zone}/purge_cache`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ tags }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error(`Cloudflare purge failed: ${String(response.status)}`);
    },
  },
});
