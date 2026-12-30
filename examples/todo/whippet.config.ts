import { defineConfig } from "whippet-lang/config";

// The smallest live app: one page, one live component, an in-memory database per visitor.
export default defineConfig({
  // At least 32 random bytes, kept out of the source. The plugin refuses to start without it.
  secret: Bun.env.WHIPPET_SECRET ?? "",
  // Sessions in an encrypted cookie. Each visitor gets one on the first visit (see app/visitor.ts), and live
  // components sign their snapshots for that session by default.
  session: {},
  // No `unsafe-eval` and no inline scripts: the browser runtime evaluates nothing from strings (decision 0260).
  // Styles allow `unsafe-inline` only because development inlines component styles (decision 0152); a built app
  // links them as files and can drop it.
  securityHeaders: {
    contentSecurityPolicy: {
      directives: {
        "default-src": ["'self'"],
        "script-src": ["'self'"],
        "style-src": ["'self'", "'unsafe-inline'"],
        "object-src": ["'none'"],
        "base-uri": ["'none'"],
      },
    },
  },
});
