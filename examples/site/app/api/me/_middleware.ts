/** Everything under `/api/me` needs a signed-in visitor; the others get a JSON 401 (decision 0212). */
import { defineMiddleware } from "whippet-lang/app";

export default defineMiddleware(({ session }) => {
  if (session.data === null) return Response.json({ status: 401, error: "Sign in first." }, { status: 401 });
});
