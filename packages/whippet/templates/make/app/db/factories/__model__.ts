/** Rows of `__modelTable__` for tests and seeders: `await __modelCamel__Factory.createMany(db, 10)`. */
import { defineFactory } from "whippet-lang/data";
import { __modelPlural__ } from "../../models/__model__";

export const __modelCamel__Factory = defineFactory(__modelPlural__, (fake) => ({
  name: fake.name(),
}));
