// app/cdn.ts: purgers for Fastly and Bunny, for `cdn: { headers, purge }` in whippet.config.ts
import type { CdnOptions } from "whippet-lang/config";

const timeout = () => AbortSignal.timeout(5_000);

/** Fastly: tags go in `Surrogate-Key`; one call purges them all. */
export const fastly: CdnOptions = {
  headers: ["surrogate-key"],
  purge: async (tags) => {
    const service = Bun.env.FASTLY_SERVICE_ID ?? "";
    const response = await fetch(`https://api.fastly.com/service/${service}/purge`, {
      method: "POST",
      headers: { "fastly-key": Bun.env.FASTLY_API_TOKEN ?? "", "surrogate-key": tags.join(" ") },
      signal: timeout(),
    });
    if (!response.ok) throw new Error(`Fastly purge failed: ${String(response.status)}`);
  },
};

/** Bunny: tags go in `CDN-Tag`; the API purges one tag per call. */
export const bunny: CdnOptions = {
  headers: ["cdn-tag"],
  purge: async (tags) => {
    const zone = Bun.env.BUNNY_PULL_ZONE_ID ?? "";
    for (const tag of tags) {
      const response = await fetch(`https://api.bunny.net/pullzone/${zone}/purgeCache`, {
        method: "POST",
        headers: { accesskey: Bun.env.BUNNY_API_KEY ?? "", "content-type": "application/json" },
        body: JSON.stringify({ CacheTag: tag }),
        signal: timeout(),
      });
      if (!response.ok) throw new Error(`Bunny purge failed: ${String(response.status)}`);
    }
  },
};
