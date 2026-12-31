/** Fills `__modelTable__` with sample rows. Call it from app/db/seed.ts, which `whippet db seed` runs. */
import { defineSeeder } from "whippet-lang/data";
import { __modelCamel__Factory } from "../factories/__model__";

export default defineSeeder(async (db) => {
  await __modelCamel__Factory.createMany(db, 10);
});
