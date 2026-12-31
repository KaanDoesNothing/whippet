import { defineConfig } from "whippet-lang/config";

// The quality-of-life helpers (decisions 0015 and 0510 to 0519) under a strict Content Security Policy: toasts,
// confirm, clipboard and share, formats, keyboard shortcuts and emoji, with no inline script or style.
export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  session: {},
  public: "./public",
  // Every page gets the toast region; actions announce results with `dispatch("toast", ...)`.
  toasts: true,
  // `:tada:` in Markdown pages becomes an accessible emoji.
  markdown: { emoji: true },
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
