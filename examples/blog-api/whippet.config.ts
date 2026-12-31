import { defineConfig } from "whippet-lang/config";
import { currentUser } from "whippet-lang/accounts";
import { defineBlueprints } from "whippet-lang/data";
import db from "./app/db";
import "./app/policies";

// Blueprint REST endpoints and a live query (decisions 0600 to 0609): `/api/posts` is generated from the posts
// model and guarded by the `posts` policy, and the home page's list renders again in every open browser when a
// post is created, changed or deleted, through the API or the page.
export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  session: {},
  accounts: true,
  email: { from: "Blog example <hello@example.com>", transport: "test" },
  blueprints: defineBlueprints({
    data: db,
    models: {
      posts: {
        actions: ["list", "show", "create", "update", "delete"],
        filters: ["status", "authorId"],
        sort: ["createdAt", "title"],
        // The columns answered: every column here, listed because nothing is answered by default (decision 0815).
        fields: ["title", "body", "status", "authorId", "authorName", "createdAt", "updatedAt"],
        writable: ["title", "body", "status"],
        perPage: 20,
        maxPerPage: 100,
        // The author comes from the signed-in user, never from the body.
        assign: (ctx) => {
          const user = currentUser(ctx);
          return { authorId: user?.id ?? "", authorName: user?.name ?? "" };
        },
      },
    },
  }),
});
