# 0022: A security audit, streaming polish, a fixed-rate load test and a performance pass

**Status:** accepted, 2026-12-31. The improvement loop continues; these come from gaps recorded in 0746, 0772 and
0777, and from the prerender header gap found in 0785, which suggests a systematic look at security is due.

1. **Security audit:** a review of the request-facing surface (live action endpoint and snapshots, sessions and
   accounts, CSRF and origin checks, redirects, uploads, static and prerendered file serving, the image endpoint,
   `fetch` lines, headers) for injection, traversal, open redirects, SSRF and missing checks, each finding fixed with
   a test that fails without the fix.
2. **Streaming polish:** a `#hash` target inside late content is scrolled to and focused when it arrives; scroll
   restore on back/forward waits for late content; an unclicked prefetch of a streamed page releases its response
   quickly; the late chunk is preloaded; and the navigation script regains headroom under its size budget.
3. **`whippet bench --rate`:** a fixed request rate that measures from the intended send time, which corrects for
   coordinated omission, plus per-path results when several paths rotate.
4. **Performance pass:** profile compile time and render throughput against `bench/baseline.json`, and make
   measurable improvements without changing behaviour.

Each lands as its own pull request, merged when CI is green. Nothing is deployed.
