// whippet.config.ts: a strict Content Security Policy for a built app.
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  securityHeaders: {
    contentSecurityPolicy: {
      directives: {
        "default-src": ["'self'"],
        // The runtime and the client bundles are files served by the app. Nothing is evaluated from strings.
        "script-src": ["'self'"],
        // A built app links its stylesheets. `whippet dev` inlines them, so development needs 'unsafe-inline'.
        "style-src": Bun.env.NODE_ENV === "production" ? ["'self'"] : ["'self'", "'unsafe-inline'"],
        "img-src": ["'self'", "data:"],
        "object-src": ["'none'"],
        "base-uri": ["'self'"],
        "form-action": ["'self'"],
        "frame-ancestors": ["'none'"],
      },
      // Start with reportOnly: true to see what a policy would block, without blocking it.
      reportOnly: false,
    },
  },
});
