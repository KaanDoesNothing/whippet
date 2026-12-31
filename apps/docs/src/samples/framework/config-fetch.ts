// whippet.config.ts
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  // Relative fetch URLs go to the API; WHIPPET_PUBLIC_API_BASE replaces it per deploy.
  runtimeConfig: { public: { apiBase: "https://api.example.com" } },
  // Other origins fetch lines may call; they are also added to the policy's connect-src.
  // Server-side lines give up after 5 seconds or 1 MB (defaults: 10 seconds and 5 MB).
  fetch: { origins: ["https://cdn.example.com"], timeout: "5s", maxSize: "1mb" },
  routeRules: {
    // Only the shell is rendered on the server; fetch lines load in the browser.
    "/dashboard/**": { render: "client" },
    // Nuxt's spelling of the same rule.
    "/account/**": { ssr: false },
  },
});
