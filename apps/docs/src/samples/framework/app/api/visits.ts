// app/api/visits.ts: POST /api/visits counts visits in storage
import type { ApiContext } from "whippet-lang/app";

export async function POST({ ctx }: ApiContext) {
  const visits = ((await ctx.storage.get<number>("data:visits")) ?? 0) + 1;
  await ctx.storage.set("data:visits", visits);
  // A value that expires: gone an hour later.
  await ctx.storage.set("data:last-visit", new Date().toISOString(), { maxAge: "1h" });
  return { visits };
}
