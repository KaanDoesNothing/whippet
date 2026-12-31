/**
 * The `whippet_notifications` table as a model (decisions 0578 and 0551): the store creates it from this model,
 * and an app that lists it among its `defineData` models gets it in `whippet make:migration` and can query it.
 */
import { t } from "elysia";
import { defineModel } from "../data/model";

/**
 * The database channel's table. Column names keep the store's snake_case; `data` is JSON text.
 *
 * @example
 * ```ts
 * import { notificationsModel } from "whippet-lang/notifications";
 * export default defineData({ database, models: { users, notifications: notificationsModel } });
 * ```
 */
export const notificationsModel = defineModel("whippet_notifications", {
  columns: {
    id: t.String(),
    user_id: t.String(),
    type: t.String(),
    data: t.String(),
    created_at: t.Integer(),
    read_at: t.Nullable(t.Integer()),
  },
  indexes: [{ columns: ["user_id", "created_at"], name: "whippet_notifications_user" }],
  // The inbox is per user; its changes are not broadcast.
  publish: false,
});
