// whippet.config.ts
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  fonts: {
    families: [
      // Downloaded when the site builds, then served by the site itself.
      { name: "Inter", weights: [400, 700], source: "google" },
      // app/fonts/lora-400.woff2 and app/fonts/lora-400-italic.woff2.
      { name: "Lora", styles: ["normal", "italic"], source: "local", fallback: "serif" },
      // One variable font for every weight.
      { name: "Fira Code", weights: [400, 600], source: "./app/fonts/fira-code.woff2", fallback: "monospace" },
    ],
  },
});
