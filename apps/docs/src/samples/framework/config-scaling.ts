// whippet.config.ts
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  health: true, // /_whippet/health/live and /_whippet/health/ready
  storage: {
    // Shared by every process and machine: locks, rate limits and scheduled runs count here.
    "": { driver: "redis", url: Bun.env.REDIS_URL ?? "redis://localhost:6379" },
  },
  realtime: {
    // publish() and live queries reach the pages open on every process.
    broker: "redis",
  },
  http: {
    maxConcurrent: 200, // requests handled at once by each process
    queue: 400, // requests that may wait for a place
    queueTimeout: "5s", // then 503 with Retry-After
  },
});
