// app/db.ts: the models bound to a database. `whippet db` and `whippet make:migration` load this default export.
import { defineData } from "whippet-lang/data";
import { defineDatabase } from "whippet-lang/db";
import { posts, teams, users } from "./data-models";

const url = Bun.env.DATABASE_URL;

export default url?.startsWith("postgres")
  ? defineData({ url, models: { teams, users, posts } })
  : defineData({ database: defineDatabase({ path: "data/app.sqlite" }), models: { teams, users, posts } });
