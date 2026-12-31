// app/api/me.ts: every field Whippet adds to ctx, in one route
import { currentUser } from "whippet-lang/accounts";
import { defineRoute } from "whippet-lang/app";
import { locale, t } from "whippet-lang/i18n";

export const GET = defineRoute({
  handler: async ({ ctx }) => {
    const user = currentUser(ctx); // the signed-in account, or null (accounts option)
    const visits = ((await ctx.storage.get<number>("data:visits")) ?? 0) + 1; // storage option
    await ctx.storage.set("data:visits", visits, { maxAge: "30d" });
    ctx.log.info("profile read", { visits }); // logging option, with the request id
    ctx.signal.throwIfAborted(); // always: aborted once the client disconnects
    return {
      signedIn: ctx.session.data !== null, // session option
      apiBase: ctx.config.public.apiBase, // runtimeConfig option
      newCheckout: ctx.flags.newCheckout, // flags option
      greeting: t("cart.greeting", { name: user?.name ?? "guest" }), // i18n option: t() and locale() read the request
      locale: locale(),
      visits,
    };
  },
});
