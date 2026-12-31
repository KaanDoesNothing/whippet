/**
 * Runs before every page and server route (decision 0212). Return a `Response` to answer early, or nothing to go
 * on to the route.
 */
import { defineMiddleware } from "whippet-lang/app";

export default defineMiddleware(({ ctx, route, url }) => {
  ctx.log.debug("__name__", { route: route.path, path: url.pathname });
});
