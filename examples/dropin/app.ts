/**
 * An existing Elysia app that already has its own JSON API, and mounts the pages of `examples/site` with one
 * `.use()` (decision 0004). It passes the site's config, so both serve the same pages.
 */
import { Elysia } from "elysia";
import { whippet } from "whippet-lang/elysia";
import config from "../site/whippet.config";
import { listUsers } from "../site/app/users";

export const app = new Elysia()
  .use(whippet({ ...config, root: import.meta.dir, pages: "../site/app/pages", public: "../site/public" }))
  // The app's own route, next to the file routes.
  .get("/api/users", () => listUsers());
