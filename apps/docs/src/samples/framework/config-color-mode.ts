// whippet.config.ts
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  // `true` for the defaults: follow the system, a `light` or `dark` class on <html>.
  colorMode: { default: "system", storageKey: "theme", attribute: "class" },
});
