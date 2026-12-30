// whippet.config.ts
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  // At least 32 random bytes, kept out of the source. Whippet refuses to start without it.
  secret: Bun.env.WHIPPET_SECRET ?? "",
});
