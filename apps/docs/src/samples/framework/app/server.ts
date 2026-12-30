// app/server.ts
import { t } from "elysia";
import { defineServer } from "whippet-lang/app";
import { rateLimit, requireRole } from "whippet-lang/auth";
import { currentRole, db } from "./db";

export default defineServer((app) =>
  app
    .post(
      "/admin/users/:id/delete",
      async ({ params, session, redirect }) => {
        // Checked on every request with the current role, so a demotion takes effect at once.
        await requireRole({ session }, "admin", currentRole);
        db.query("DELETE FROM users WHERE id = ?").run(params.id);
        return redirect("/admin/users", 303);
      },
      { params: t.Object({ id: t.Integer() }) },
    )
    .post("/account/promote", async ({ session, redirect }) => {
      await requireRole({ session }, ["admin", "staff"], currentRole);
      // ... change the role in the database, then give the session a new id:
      await session.regenerate();
      return redirect("/account", 303);
    })
    .post("/api/search", ({ body }) => body, {
      body: t.Object({ q: t.String() }),
      // Behind a proxy every request comes from the proxy's address: key on the client IP it forwards.
      beforeHandle: rateLimit({
        window: "1m",
        max: 30,
        key: ({ request }) => request.headers.get("fly-client-ip") ?? "unknown",
      }),
    }),
);
