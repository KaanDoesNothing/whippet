/** The `__modelTable__` table. `whippet make migration` writes the migration that creates or changes it. */
import { t } from "elysia";
import { defineModel } from "whippet-lang/data";

export const __modelPlural__ = defineModel("__modelTable__", {
  columns: {
    id: t.Integer(),
    name: t.String({ maxLength: 200 }),
  },
  timestamps: true,
});
