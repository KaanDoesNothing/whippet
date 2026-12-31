// whippet.config.ts
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  storage: {
    // Cached pages and cached() results survive restarts.
    cache: { driver: "fs", base: ".whippet/cache" },
    // App data shared by every process on this machine.
    data: { driver: "sqlite", path: ".whippet/data.sqlite" },
    // Shared by every server: needs a Redis server.
    shared: { driver: "redis", url: Bun.env.REDIS_URL ?? "redis://localhost:6379" },
  },
});
