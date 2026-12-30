/**
 * Form handlers: sign up, sign in, sign out and add a note. `whippet dev` and `whippet start` add these routes
 * next to the pages. Every form posts here and is answered with a redirect (post, redirect, get), so forms work
 * without JavaScript and reloading a page never sends a form twice.
 */
import { t } from "elysia";
import { defineServer } from "whippet-lang/app";
import { hashPassword, rateLimit, requireSession, verifyPassword } from "whippet-lang/auth";
import { addNote, createUser, findLogin } from "./db";

export default defineServer((app) =>
  app
    .post(
      "/signup",
      async ({ body, session, redirect }) => {
        const name = body.name.trim();
        const id = createUser(body.email.trim().toLowerCase(), name, await hashPassword(body.password));
        if (id === null) return redirect("/signup?taken=1", 303);
        // A new session id on every sign-in, which prevents session fixation.
        await session.set({ userId: id, name });
        return redirect("/notes", 303);
      },
      {
        body: t.Object({
          name: t.String({ minLength: 1, maxLength: 100 }),
          email: t.String({ format: "email", maxLength: 254 }),
          password: t.String({ minLength: 8, maxLength: 1024 }),
        }),
      },
    )
    .post(
      "/login",
      async ({ body, session, redirect }) => {
        const login = findLogin(body.email.trim().toLowerCase());
        // Unknown addresses are checked against a dummy hash, so both answers take as long.
        if (!(await verifyPassword(body.password, login?.passwordHash ?? null)) || login === null) {
          return redirect("/login?failed=1", 303);
        }
        await session.set({ userId: login.id, name: login.name });
        return redirect("/notes", 303);
      },
      {
        body: t.Object({ email: t.String({ maxLength: 254 }), password: t.String({ maxLength: 1024 }) }),
        // Ten tries per address every 15 minutes, keyed by the account: behind a proxy every visitor would share
        // the proxy's IP address.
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
    })
    .post(
      "/notes",
      ({ body, session, redirect }) => {
        // Signed-out visitors are sent to /login, as on the notes page itself.
        const { userId } = requireSession({ session });
        addNote(userId, body.text.trim());
        return redirect("/notes", 303);
      },
      { body: t.Object({ text: t.String({ minLength: 1, maxLength: 500 }) }) },
    ),
);
