import { defineConfig } from "whippet-lang/config";

// `whippet build` and `whippet dev` make the browser scripts with Vite, through vite.config.ts if there is one.
export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  vite: true,
});
