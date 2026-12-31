/**
 * `GET /api/users/:id`: one user as JSON (decision 0210). The schema turns `"2"` into `2`; `/api/users/abc` and an
 * unknown id are both a JSON 404.
 */
import { t } from "elysia";
import { defineRoute } from "whippet-lang/app";
import { findUser } from "../../users";

export const GET = defineRoute({
  params: t.Object({ id: t.Integer({ minimum: 1 }) }),
  handler: async ({ params, notFound }) => {
    const user = (await findUser(params.id)) ?? notFound();
    return { id: user.id, name: user.name, bio: user.bio };
  },
});
