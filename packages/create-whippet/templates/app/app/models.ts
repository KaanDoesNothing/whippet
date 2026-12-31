/**
 * The app's models: each table described once with `t` schemas, the schema system routes and forms use too.
 * Change a model, then run `bunx whippet make:migration` to write the migration that changes the table. Users
 * are not a model here: the accounts store keeps them in whippet_users (see whippet.config.ts).
 */
import { t } from "elysia";
import { defineModel } from "whippet-lang/data";

/** A signed-in user's notes. `userId` is the accounts system's user id. */
export const notes = defineModel("notes", {
  columns: {
    id: t.Integer(),
    userId: t.String(),
    text: t.String({ minLength: 1, maxLength: 500 }),
  },
  timestamps: true,
  indexes: [{ columns: ["userId", "createdAt"] }],
});
