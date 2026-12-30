import { defineMiddleware } from "../../../../../../src/router/middleware";

export default defineMiddleware(({ notFound }) => notFound());
