// whippet.config.ts
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  site: { url: "https://example.com" },
  i18n: {
    locales: ["en", "de"],
    defaultLocale: "en",
    // English at /about, German at /de/about. "prefix" puts English under /en too.
    strategy: "prefix_except_default",
    // One catalog per locale: app/locales/en.json, app/locales/de.json (or .ts).
    messages: "./app/locales",
    // Send / to the visitor's language: a remembered choice, else Accept-Language.
    detect: true,
  },
});
