/**
 * An existing Elysia app that already has its own JSON API, and mounts the pages of `examples/site` with one
 * `.use()` (decision 0004). It passes the site's config and applies the site's `app/server.ts` (sign-in and
 * sign-out) to itself, so both serve the same pages and the same forms (decision 0130).
 */
import { Elysia } from "elysia";
import { whippet } from "whippet-lang/elysia";
import config from "../site/whippet.config";
import signIn from "../site/app/server";
import { listUsers } from "../site/app/users";

// The site's directories, relative to this folder: pages, server routes and middleware (decisions 0210 and 0212).
const site = {
  root: import.meta.dir,
  pages: "../site/app/pages",
  api: "../site/app/api",
  middleware: "../site/app/middleware",
  public: "../site/public",
};

// `signIn` takes a `WhippetApp`: an app right after `.use(whippet(...))`, before it has other routes.
export const app = signIn(new Elysia().use(whippet({ ...config, ...site })))
  // The app's own route, next to the site's server routes under /api.
  .get("/api/users", () => listUsers());
