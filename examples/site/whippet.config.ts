import { defineConfig } from "whippet-lang/config";

// The same object `examples/dropin` passes to `app.use(whippet(...))` (decision 0004).
export default defineConfig({
  // At least 32 random bytes, kept out of the source. The plugin refuses to start without it.
  secret: Bun.env.WHIPPET_SECRET ?? "",
  // Sessions in an encrypted cookie; the layout reads `ctx.session` in its `@route`.
  session: {},
  // The public address, for canonical links, Open Graph URLs and /sitemap.xml (decisions 0214 and 0215).
  site: { url: "https://example.com", sitemap: { exclude: ["/login", "/oops", "/users/me"] } },
});
