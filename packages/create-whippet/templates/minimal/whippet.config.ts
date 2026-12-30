import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  // At least 32 random bytes. create-whippet wrote one into .env, which Bun loads and git ignores.
  secret: Bun.env.WHIPPET_SECRET ?? "",
  // `true` adds Tailwind CSS to every page (needs tailwindcss, @tailwindcss/postcss and postcss).
  tailwind: false,
});
