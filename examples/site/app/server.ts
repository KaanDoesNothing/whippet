/**
 * Sign-in and sign-out for the example site (decision 0130). `whippet dev` and `whippet start` apply this file to
 * the app; `examples/dropin` applies the same function to its own app, so both behave the same.
 */
import { t } from "elysia";
import { defineServer } from "whippet-lang/app";
import { rateLimit, verifyPassword } from "whippet-lang/auth";
import { findLogin } from "./users";

export default defineServer((app) =>
  app
    .post(
      "/login",
      async ({ body, session, redirect }) => {
        const login = await findLogin(body.email);
        // Unknown addresses are checked against a dummy hash, so both answers take as long.
        if (!(await verifyPassword(body.password, login?.passwordHash ?? null)) || login === null) {
          return redirect("/login?failed=1", 303);
        }
        // A new session id on every sign-in, which prevents session fixation.
        await session.set({ userId: login.user.id, name: login.user.name });
        return redirect("/users/me", 303);
      },
      {
        body: t.Object({ email: t.String({ maxLength: 254 }), password: t.String({ maxLength: 1024 }) }),
        // Ten tries per address every 15 minutes. The key is the account, because behind a proxy every visitor
        // would share the proxy's IP address.
        beforeHandle: rateLimit<{ body: { email: string } }>({
          window: "15m",
          max: 10,
          key: ({ body }) => body.email.trim().toLowerCase(),
        }),
      },
    )
    .post("/logout", async ({ session, redirect }) => {
      await session.clear();
      return redirect("/", 303);
    }),
);
