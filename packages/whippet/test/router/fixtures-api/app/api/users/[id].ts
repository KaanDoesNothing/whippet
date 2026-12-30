import { t } from "elysia";
import { defineRoute } from "../../../../../../src/router/api-route";

export const GET = defineRoute({
  params: t.Object({ id: t.Integer() }),
  handler: ({ params, notFound, ctx }) =>
    params.id === 1 ? { id: params.id, signedIn: ctx.session.data !== null } : notFound(),
});

export const PATCH = defineRoute({
  params: t.Object({ id: t.Integer() }),
  handler: ({ redirect }) => redirect("/api/users/1"),
});
