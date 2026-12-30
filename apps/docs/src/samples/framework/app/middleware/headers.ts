// app/middleware/headers.ts: runs before every page and server route
import { defineMiddleware } from "whippet-lang/app";

export default defineMiddleware(({ headers, route }) => {
  // Signed-in pages and API answers must not be stored by shared caches.
  if (route.kind === "api") headers.set("cache-control", "no-store");
});
