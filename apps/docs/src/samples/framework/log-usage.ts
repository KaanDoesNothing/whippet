// app/api/orders/import.ts
import { defineRoute } from "whippet-lang/app";
import { log } from "whippet-lang/log";

export const POST = defineRoute({
  handler: ({ ctx }) => {
    // ctx.log adds the request id, the same id an error page shows.
    ctx.log.info("import started", { authorization: "Bearer abc" }); // logged as authorization="[redacted]"
    log.channel("audit").warn("orders imported", { count: 12 });
    return { ok: true };
  },
});
