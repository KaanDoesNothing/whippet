// app/api/checkout.ts: runtime config on the server
import type { ApiContext } from "whippet-lang/app";

export function POST({ ctx }: ApiContext) {
  // ctx.config.paymentsKey never reaches the browser; only ctx.config.public does.
  return { retries: ctx.config.retries, hasKey: ctx.config.paymentsKey !== "" };
}
