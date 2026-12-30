# After milestone 9: production readiness

On 2026-12-30 the user asked for Whippet to become a production-ready, Nuxt-like full framework, with
performance work and security hardening, built in a self-paced loop. Milestones 4 to 9 come first, in order.
Then, each as its own small milestone with a plan, tests, docs and decision records:

1. **Server routes and middleware:** `app/api/**.ts` file routes returning JSON with `t` validation;
   `app/middleware/*.ts` run per route group (auth, headers), typed with the plugin's context.
2. **Error pages:** `error.whip` for 500s next to `404.whip`, with the error id in production.
3. **Head and SEO:** a typed `@head`-style API for title, meta, Open Graph and canonical links from pages and
   layouts, `sitemap.xml` and `robots.txt` generation from routes.
4. **Assets:** content-hashed static assets with immutable caching, image handling (sizes, `srcset`, lazy
   loading) without a native dependency if Bun allows it.
5. **HTTP performance:** compression (gzip, brotli, zstd where Bun supports it), `ETag`/`Last-Modified` for
   `public/` and prerendered files, streaming HTML for large pages.
6. **i18n:** locale routing (`/en/...`), message catalogs with typed keys, `Accept-Language` negotiation.
7. **Deploy targets within Bun:** single-file executables (`bun build --compile`), a Dockerfile template,
   and static hosting for prerendered sites. Nothing is deployed without asking.
8. **Performance:** profile compile time and render throughput, keep `bench/baseline.json` honest, add a
   browser runtime size budget, and cache compiled templates in development.
9. **Security hardening:** a full threat-model review, fuzzing of the action endpoint and the session
   cookie parser, Content Security Policy helpers, security headers by default, and dependency audits in CI.

"Production ready" here means the code, tests and docs meet that bar. The README keeps the AI-experiment notice
and says plainly that nothing has had an external security audit.
