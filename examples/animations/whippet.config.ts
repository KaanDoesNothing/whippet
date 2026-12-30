import { defineConfig } from "whippet-lang/config";

// Built-in animations (decisions 0012 and 0350 to 0359) under a strict Content Security Policy: no inline scripts or
// styles and no `unsafe-eval`. Transitions run through the Web Animations API and CSS classes, which need neither.
export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  session: {},
  public: "./public",
  // Page swaps cross-fade through the View Transitions API where the browser has it.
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
