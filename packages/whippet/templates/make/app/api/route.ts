/** `GET __route__`: answers JSON (decision 0210). Export `POST`, `PUT` or `DELETE` for other methods. */
import { defineRoute } from "whippet-lang/app";

export const GET = defineRoute({
  handler: () => ({ ok: true, route: "__route__" }),
});
