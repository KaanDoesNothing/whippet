import { defineMiddleware } from "../../../../../src/router/middleware";

export default defineMiddleware(({ headers }) => {
  headers.append("set-cookie", "seen=1; Path=/");
});
