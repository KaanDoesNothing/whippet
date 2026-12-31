import { defineConfig } from "whippet-lang/config";

// A dashboard built with the shadcn/ui port (decisions 0650 to 0664), under a strict Content Security Policy: the
// components need no inline scripts, no `style` attributes and no `unsafe-eval`. `whippet ui init` set `tailwind`
// and `colorMode`, and `whippet ui add --all` copied the components into app/components/ui.
export default defineConfig({
  tailwind: { input: "app/tailwind.css" },
  colorMode: true,
  secret: Bun.env.WHIPPET_SECRET ?? "",
  session: {},
  toasts: true,
  securityHeaders: {
    contentSecurityPolicy: {
      directives: {
        "default-src": ["'self'"],
        "script-src": ["'self'"],
        // Development inlines component styles (decision 0152), as in the todo, admin and ui suites; a build links
        // them as files, and no component writes a style attribute.
        "style-src": ["'self'", "'unsafe-inline'"],
        "img-src": ["'self'"],
        "object-src": ["'none'"],
        "base-uri": ["'self'"],
      },
    },
  },
});
