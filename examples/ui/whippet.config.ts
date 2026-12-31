import { defineConfig } from "whippet-lang/config";

// The gallery of `whippet-lang/ui` (decisions 0520 to 0529) under a strict Content Security Policy: the components
// need no inline scripts or styles and no `unsafe-eval`.
export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  session: {},
  public: "./public",
  colorMode: true,
  securityHeaders: {
    contentSecurityPolicy: {
      directives: {
        "default-src": ["'self'"],
        "script-src": ["'self'"],
        // Development inlines component styles (decision 0152), as in the todo and admin suites; a build links them as
        // files, and no component writes a style attribute.
        "style-src": ["'self'", "'unsafe-inline'"],
        "object-src": ["'none'"],
        "base-uri": ["'self'"],
      },
    },
  },
});
