import { defineConfig } from "whippet-lang/config";

// Smooth navigation (decisions 0011 and 0310 to 0319) on a small site, under a strict Content Security Policy:
// no inline scripts or styles and no `unsafe-eval` anywhere.
export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  session: {},
  public: "./public",
  navigation: true,
  securityHeaders: {
    contentSecurityPolicy: {
      directives: {
        "default-src": ["'self'"],
        "script-src": ["'self'"],
        "style-src": ["'self'"],
        "object-src": ["'none'"],
        "base-uri": ["'self'"],
      },
    },
  },
});
