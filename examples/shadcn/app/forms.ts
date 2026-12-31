/**
 * The dashboard's forms (decisions 0450 and 0660). `profile` is a plain post that works without JavaScript;
 * `invite` is checked by a live action, which shows a toast when it succeeds.
 */
import { t } from "elysia";
import { defineForm } from "whippet-lang/forms";

export const profile = defineForm(
  t.Object({
    name: t.String({ minLength: 2, maxLength: 50 }),
    email: t.String({ format: "email", maxLength: 254 }),
    bio: t.Optional(t.String({ maxLength: 160 })),
    role: t.Union([t.Literal("developer"), t.Literal("designer"), t.Literal("manager")]),
    plan: t.Union([t.Literal("free"), t.Literal("pro"), t.Literal("team")]),
    notifications: t.Boolean(),
    terms: t.Literal(true),
  }),
  {
    name: "profile",
    messages: {
      name: { minLength: "Use at least 2 characters." },
      terms: "Accept the terms to continue.",
    },
  },
);

export const invite = defineForm(t.Object({ email: t.String({ format: "email", maxLength: 254 }) }), {
  name: "invite",
});
