import { defineConfig } from "whippet-lang/config";
import { accounts } from "./app/accounts";
import { flags } from "./app/flags";
import { uploads } from "./app/storage";

// The same object `examples/dropin` passes to `app.use(whippet(...))` (decision 0004).
export default defineConfig({
  // At least 32 random bytes, kept out of the source. The plugin refuses to start without it.
  secret: Bun.env.WHIPPET_SECRET ?? "",
  // Sessions in an encrypted cookie; the layout reads `ctx.session` in its `@route`.
  session: {},
  // GET /_whippet/health answers 200 with the build id, for load balancers and container checks (decision 0303).
  health: true,
  // The public address, for canonical links, Open Graph URLs and /sitemap.xml (decisions 0214 and 0215).
  // `robots: true` serves /robots.txt; outside production it tells crawlers to stay away (decision 0468).
  site: { url: "https://example.com", sitemap: { exclude: ["/login", "/oops", "/users/me"] }, robots: true },
  // Inter, served by the site itself with a size-adjusted fallback, as `--font-inter` (decisions 0461 and 0462).
  fonts: { families: [{ name: "Inter", weights: [400, 700], source: "./app/fonts/inter.woff2" }] },
  // Light and dark mode without a flash, under a strict Content-Security-Policy (decisions 0464 and 0465).
  colorMode: true,
  // Pages that load `og` get a generated 1200 × 630 preview image (decisions 0466 and 0467).
  // The second font fills in the accented letters the first, an ASCII subset, lacks (decision 0923).
  og: { template: "app/og/Default.whip", fonts: ["app/og/inter-bold.ttf", "app/og/dejavu-sans-bold.ttf"] },
  // English at /about, German at /de/about, messages in app/locales (decisions 0290 to 0299). `detect` sends `/` to
  // the visitor's language once they have chosen one or their browser asks for German.
  i18n: { locales: ["en", "de"], defaultLocale: "en", detect: true },
  // Avatars, on disk outside `public`; form posts over 2 MB are refused before they are read (decisions 0453 to 0456).
  uploads: {
    storage: uploads,
    maxFileSize: "1mb",
    maxRequestSize: "2mb",
    types: ["image/png", "image/jpeg", "image/webp"],
  },
  // Email (decision 0546): in development and tests messages stay in the outbox (DevTools, Emails). In production
  // the transport comes from WHIPPET_EMAIL_TRANSPORT, such as smtp://user:password@host:587 or resend://KEY.
  // The example keeps messages in memory when no transport is set, even under `whippet start`; a real app leaves
  // `transport` out, so a missing WHIPPET_EMAIL_TRANSPORT stops it at startup instead.
  email: { from: "Whippet example <hello@example.com>", transport: Bun.env.WHIPPET_EMAIL_TRANSPORT ?? "test" },
  // Feature flags (decision 0547), as `ctx.flags` in pages and server routes.
  flags,
  // Accounts (decisions 0560 to 0569): sign-in at /login, sign-up, password reset and settings, ready made.
  accounts,
});
