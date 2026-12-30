// app/api/users/[id].ts: GET and PATCH /api/users/:id
import { t } from "elysia";
import { defineRoute } from "whippet-lang/app";
import { db, findUser } from "../../db";

export const GET = defineRoute({
  // "42" in the URL becomes the number 42; /api/users/abc is a 404.
  params: t.Object({ id: t.Integer() }),
  handler: ({ params, notFound }) => findUser(params.id) ?? notFound(),
});

export const PATCH = defineRoute({
  params: t.Object({ id: t.Integer() }),
  // Properties the schema does not name are removed before the handler sees the body.
  body: t.Object({ name: t.String({ minLength: 1, maxLength: 100 }) }),
  handler: ({ params, body }) => {
    db.query("UPDATE users SET name = ? WHERE id = ?").run(body.name, params.id);
    return findUser(params.id);
  },
});
