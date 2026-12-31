import { defineConfig } from "whippet-lang/config";
import "./app/flags";

// The project the email and flag tests run against (decisions 0546 and 0548).
export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  session: {},
  pages: "./app/pages",
  api: "./app/api",
  identity: (ctx) => {
    const id: unknown = ctx.session.data === null ? undefined : Reflect.get(ctx.session.data, "userId");
    return typeof id === "number" ? `user-${String(id)}` : "guest";
  },
  email: { from: "Acme <hello@acme.test>" },
  flags: {
    beta: { default: false, allow: ["user-7"], description: "The beta section" },
    banner: { default: true, public: true },
  },
});
