// app/api/search.ts: a slow search that stops when the client disconnects
import { defineRoute } from "whippet-lang/app";
import db from "./data-db";

export const GET = defineRoute({
  handler: async ({ ctx, query }) => {
    // Postgres cancels the statement on the server; SQLite checks before each statement.
    const posts = await db.withSignal(ctx.signal).posts.where({ published: true }).limit(50).all();
    // Your own timeout and the request's signal together: whichever comes first stops the call.
    const response = await fetch(`https://search.example.com/?q=${encodeURIComponent(String(query.q ?? ""))}`, {
      signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(5_000)]),
    });
    ctx.signal.throwIfAborted(); // nothing more to do for a client that is gone
    return { posts, hits: (await response.json()) as unknown };
  },
});
