// whippet.config.ts
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  site: { url: "https://example.com" },
  og: {
    // Renders one <svg width="1200" height="630">.
    template: "app/og/Default.whip",
    // TrueType or OpenType files for the image's text.
    fonts: ["app/og/inter-bold.ttf"],
  },
});
