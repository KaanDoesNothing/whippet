# 0021: Windows test parity, a load tester, streamed navigation and a Vercel adapter

**Status:** accepted, 2026-12-31. The user asked to continue the improvement loop. These come from gaps recorded in
earlier decisions.

1. **Windows parity:** the test suite passes on Linux CI, but five telemetry tests fail on Windows (found in 0766's
   work). Whippet is Bun-first and Bun runs on Windows, so the suite should pass there too.
2. **`whippet bench <url>`:** the load tester listed in 0019: requests per second, latency percentiles and errors
   for a running app, without a dependency.
3. **Streamed navigation:** smooth navigation (0011) waits for every deferred load (0746 gap); it should show the
   `@pending` content and fill in late content the way a full page load does, and `fetch` lines in late content
   should be pre-filled from the server.
4. **Vercel adapter for apps:** `whippet build --preset vercel` writes Vercel's Build Output API: prerendered pages and
   assets as static files, and the server as a Bun function, so a Whippet app deploys to Vercel as the docs do.

Each lands as its own pull request, merged when CI is green. Nothing is deployed.
