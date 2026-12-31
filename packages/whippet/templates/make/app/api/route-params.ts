/** `GET __route__`: answers JSON (decision 0210). The schema checks the path's parameters before the handler. */
import { t } from "elysia";
import { defineRoute } from "whippet-lang/app";

export const GET = defineRoute({
  params: t.Object({
    __param__: t.String({ maxLength: 200 }),
  }),
  handler: ({ params }) => ({ ok: true, params }),
});
