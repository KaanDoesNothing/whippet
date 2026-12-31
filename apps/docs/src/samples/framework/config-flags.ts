// whippet.config.ts
import { defineConfig } from "whippet-lang/config";
import { flags } from "./app/flags";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  session: {},
  // Who a visitor is for rollouts: the signed-in user, else the session.
  identity: (ctx) => (ctx.session.data ? `user-${String(ctx.session.data.userId)}` : (ctx.session.id ?? "guest")),
  flags,
  // Overrides shared by every server process and by `whippet flags set`.
  storage: { flags: { driver: "fs", base: ".whippet/flags" } },
});
