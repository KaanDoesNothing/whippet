import { defineConfig } from "whippet-lang/config";

// A blog built as a single-page app (decisions 0014 and 0500 to 0509): `whippet build --static --spa` writes every
// page as a shell, and `fetch` lines load the posts from a separate API in the browser. `apiBase` points at it;
// set WHIPPET_PUBLIC_API_BASE when building for another address.
export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  public: "./public",
  runtimeConfig: { public: { apiBase: "http://localhost:4319" } },
  // Pages swap without a reload (decision 0011); `--spa` turns this on by itself, `--static` alone does not.
  navigation: true,
  // Under `whippet dev` the same strict policy the static host sends: no inline scripts or styles, no eval.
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
