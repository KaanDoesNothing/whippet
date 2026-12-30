import { t } from "elysia";
import { defineRoute } from "../../../../../../src/router/api-route";

export const GET = defineRoute({
  query: t.Object({ limit: t.Integer({ default: 2, maximum: 10 }) }),
  handler: ({ query }) => ({ limit: query.limit }),
});

export const POST = defineRoute({
  body: t.Object({ name: t.String({ minLength: 1 }), age: t.Optional(t.Integer()) }),
  handler: ({ body }) => Response.json({ created: body }, { status: 201 }),
});
