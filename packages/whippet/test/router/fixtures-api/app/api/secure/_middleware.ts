import { defineMiddleware } from "../../../../../../src/router/middleware";

export default defineMiddleware(({ request, headers }) => {
  if (request.headers.get("authorization") !== "Bearer ok") {
    return Response.json({ status: 401, error: "Sign in" }, { status: 401 });
  }
  headers.append("x-order", "secure");
});
