// whippet.config.ts: one Postgres server instead of Redis
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  storage: {
    "": { driver: "postgres", url: Bun.env.DATABASE_URL ?? "" },
  },
  realtime: {
    broker: { url: Bun.env.DATABASE_URL ?? "", channel: "shop_push" },
  },
});
