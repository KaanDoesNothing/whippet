/**
 * Who may do what with a __title__. `can(ctx, "update", item)` and `authorize(ctx, "delete", item)` find this policy
 * through `matches`. Import this file once at startup, for example from app/server.ts.
 */
import { definePolicy, type AccountUser } from "whippet-lang/accounts";

/** What the policy checks; use the model's row type instead, such as `RowOf<typeof posts>`. */
export interface __Name__ {
  readonly id: number;
  readonly ownerId: string;
}

export const __camel__Policy = definePolicy<__Name__>("__name__", {
  matches: (value): value is __Name__ => typeof value === "object" && value !== null && "ownerId" in value,
  view: () => true,
  update: (user: AccountUser, item: __Name__) => item.ownerId === user.id,
  delete: (user: AccountUser, item: __Name__) => item.ownerId === user.id,
});
