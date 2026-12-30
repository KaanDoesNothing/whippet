import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  // `true` builds `@import "tailwindcss";` and scans the project, .whip and .md files included.
  tailwind: true,
  // Or name your own input, which starts with `@import "tailwindcss";` and may add `@theme` and `@source`:
  // tailwind: { input: "app/tailwind.css" },
});
