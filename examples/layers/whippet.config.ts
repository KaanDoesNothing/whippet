import { defineConfig } from "whippet-lang/config";

// A project that extends a base layer and uses one local module (decisions 0430 to 0439).
export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  // The base layer gives the layout, the home page and robots.txt; this project replaces its about page.
  extends: ["./base"],
  // Adds a script to every page and an API route that counts page views.
  modules: ["./modules/analytics.ts"],
});
