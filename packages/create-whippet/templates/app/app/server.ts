/**
 * Form handlers next to the pages. Signing up, in and out comes from `accounts` in whippet.config.ts, with ready
 * pages at /signup and /login. Every form posts and is answered with a redirect (post, redirect, get), so forms
 * work without JavaScript and reloading a page never sends a form twice.
 */
import { t } from "elysia";
import { defineServer } from "whippet-lang/app";
import { requireUser } from "whippet-lang/accounts";
import { addNote } from "./db";

export default defineServer((app) =>
  app.post(
    "/notes",
    async ({ body, whippet, redirect }) => {
      // Signed-out visitors are sent to /login, as on the notes page itself.
      const user = requireUser(whippet);
      await addNote(user.id, body.text.trim());
      return redirect("/notes", 303);
    },
    { body: t.Object({ text: t.String({ minLength: 1, maxLength: 500 }) }) },
  ),
);
