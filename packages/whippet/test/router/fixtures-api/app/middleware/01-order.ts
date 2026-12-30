import { defineMiddleware } from "../../../../../src/router/middleware";

export default defineMiddleware(({ headers, route, url }) => {
  headers.append("x-order", "global");
  headers.set("x-route", `${route.kind} ${route.path}`);
  if (url.searchParams.has("stop")) return new Response("stopped", { status: 418 });
});
