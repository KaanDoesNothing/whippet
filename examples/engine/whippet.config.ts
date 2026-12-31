import { defineConfig } from "whippet-lang/config";

// The server engine in one config (decisions 0400 to 0419): storage, route rules, runtime config and tasks.
export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  session: {},
  // Cached pages and cached() results in files, so they survive a restart; everything else in memory.
  storage: { cache: { driver: "fs", base: ".whippet/cache" } },
  routeRules: {
    // The home page renders at most once a minute; signed-in visitors always get a fresh one.
    "/": { swr: 60 },
    // The quote API is open to other sites (reading only) and cached for an hour.
    "/api/quote": { cors: true, swr: "1h" },
    "/about": { redirect: { to: "/", status: 301 } },
  },
  runtimeConfig: {
    // Server only: set WHIPPET_GREETING to change it.
    greeting: "Hello",
    // Also in the browser: WHIPPET_PUBLIC_SITE_NAME.
    public: { siteName: "Engine example" },
  },
  // Every night at 03:00, server time.
  scheduledTasks: { "0 3 * * *": ["cleanup"] },
});
