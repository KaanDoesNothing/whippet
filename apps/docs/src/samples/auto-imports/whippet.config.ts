import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  autoImports: {
    // Every PascalCase .whip file in these folders, searched recursively.
    components: ["app/components", { dir: "app/components/forms", prefix: "Form" }],
    // Named exports usable as plain names in expressions.
    helpers: [{ from: "./app/format", names: ["money", "shortDate"] }],
  },
});
