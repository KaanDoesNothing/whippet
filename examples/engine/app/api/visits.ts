// POST /api/visits: counts a visit in storage.
import type { ApiContext } from "whippet-lang/app";

export async function POST({ ctx }: ApiContext) {
  const visits = ((await ctx.storage.get<number>("visits")) ?? 0) + 1;
  await ctx.storage.set("visits", visits);
  return { visits };
}
