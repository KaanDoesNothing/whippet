import { defineConfig } from "whippet-lang/config";

// The same object `examples/dropin` passes to `app.use(whippet(...))` (decision 0004).
export default defineConfig({
  // At least 32 random bytes, kept out of the source. The plugin refuses to start without it.
  secret: Bun.env.WHIPPET_SECRET ?? "",
  // Sessions in an encrypted cookie; the layout reads `ctx.session` in its `@route`.
  session: {},
  // GET /_whippet/health answers 200 with the build id, for load balancers and container checks (decision 0303).
  health: true,
  // The public address, for canonical links, Open Graph URLs and /sitemap.xml (decisions 0214 and 0215).
  site: { url: "https://example.com", sitemap: { exclude: ["/login", "/oops", "/users/me"] } },
  // English at /about, German at /de/about, messages in app/locales (decisions 0290 to 0299). `detect` sends `/` to
  // the visitor's language once they have chosen one or their browser asks for German.
  i18n: { locales: ["en", "de"], defaultLocale: "en", detect: true },
});
