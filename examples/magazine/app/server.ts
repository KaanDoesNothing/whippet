/**
 * The magazine's own Elysia routes: the feeds and the search index of `app/routes.ts`. `prerender.routes` lists
 * their paths, so every build writes them as files, the static one included (decisions 0911 and 0920).
 */
import { defineServer } from "whippet-lang/app";
import { feedRoutes } from "./routes";

export default defineServer((app) => app.use(feedRoutes()));
