import { Elysia } from "elysia";
import { whippet } from "whippet-lang/elysia";

const buckets = new Map<string, number>();

new Elysia().use(
  whippet({
    secret: Bun.env.WHIPPET_SECRET ?? "",
    path: "/_whippet",
    live: {
      expiry: "2h", // how long a snapshot is accepted
      maxBody: 1024 * 1024, // largest action request, in bytes
      // Called before the guard of every action; false answers 429.
      rateLimit: ({ ctx, action }) => {
        const key = `${ctx.session.id ?? "guest"}:${action}`;
        const count = (buckets.get(key) ?? 0) + 1;
        buckets.set(key, count);
        return count <= 60;
      },
    },
  }),
);
