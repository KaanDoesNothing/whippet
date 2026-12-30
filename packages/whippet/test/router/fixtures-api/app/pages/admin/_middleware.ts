import { defineMiddleware } from "../../../../../../src/router/middleware";

export default defineMiddleware(({ request, headers, redirect }) => {
  if (request.headers.get("x-admin") !== "yes") redirect("/login");
  headers.append("x-order", "admin");
});
