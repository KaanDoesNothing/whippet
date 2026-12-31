// whippet.config.ts
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  jobs: {
    // "memory" outside production and "sqlite" in production unless you say otherwise.
    backend: "sqlite",
    path: "data/whippet.sqlite",
    // Jobs run at the same time in the server process; 0 leaves them to `whippet jobs work`.
    workers: 2,
  },
});
