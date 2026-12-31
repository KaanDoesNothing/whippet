import { defineConfig } from "whippet-lang/config";

// The project the tests of `whippet-lang/test` run against.
export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  session: {},
});
