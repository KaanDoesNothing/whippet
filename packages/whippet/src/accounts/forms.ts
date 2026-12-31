/**
 * The forms of the built-in pages (decision 0566), defined once with `defineForm` so a refused post comes back
 * with the same messages with or without JavaScript. Passwords are never sent back to the page.
 */
import { t } from "elysia";
import { defineForm } from "../forms/form";

const email = t.String({ format: "email", maxLength: 254 });
// The longest password accepted: argon2 hashes any length, but a megabyte of input is a cheap way to burn CPU.
const password = t.String({ minLength: 1, maxLength: 1024 });
const checkbox = t.Optional(t.String({ maxLength: 8 }));
const token = t.String({ minLength: 1, maxLength: 200 });

const messages = {
  email: "Enter your email address.",
  password: "Enter your password.",
  name: "Enter your name (100 characters or fewer).",
};

/**
 * The forms of the built-in pages. A page of your own reads a refused post's values and messages from them.
 *
 * @example
 * ```ts
 * // app/pages/auth/sign-in.whip
 * @route
 *   load submitted = await accountForms.signIn.submitted()
 * ```
 */
export const accountForms = {
  signIn: defineForm(t.Object({ email, password, remember: checkbox }), { name: "sign-in", messages }),
  signUp: defineForm(t.Object({ name: t.String({ minLength: 1, maxLength: 100 }), email, password }), {
    name: "sign-up",
    messages,
  }),
  forgot: defineForm(t.Object({ email }), { name: "forgot-password", messages }),
  reset: defineForm(t.Object({ token, password }), {
    name: "reset-password",
    messages: { password: messages.password },
  }),
  provider: defineForm(
    t.Object({
      email: t.Optional(t.String({ maxLength: 254 })),
      token: t.Optional(token),
      code: t.Optional(t.String({ maxLength: 12 })),
      remember: checkbox,
    }),
    { name: "provider" },
  ),
  changeEmail: defineForm(t.Object({ email, current: t.Optional(password) }), {
    name: "change-email",
    messages,
    sensitive: ["current"],
  }),
  changePassword: defineForm(t.Object({ current: t.Optional(password), password }), {
    name: "change-password",
    messages: { password: messages.password },
    sensitive: ["current"],
  }),
  deleteAccount: defineForm(t.Object({ current: t.Optional(password), confirm: t.String({ maxLength: 254 }) }), {
    name: "delete-account",
    messages: { confirm: "Type your email address to confirm." },
    sensitive: ["current"],
  }),
  createToken: defineForm(
    t.Object({
      name: t.String({ minLength: 1, maxLength: 60 }),
      scopes: t.Optional(t.Array(t.String({ maxLength: 64 }), { maxItems: 32 })),
      days: t.Optional(t.String({ pattern: "^[0-9]{1,3}$" })),
    }),
    { name: "create-token", messages: { name: "Give the token a name (60 characters or fewer)." } },
  ),
  revokeToken: defineForm(t.Object({ id: t.String({ minLength: 1, maxLength: 64 }) }), { name: "revoke-token" }),
  empty: defineForm(t.Object({}), { name: "empty" }),
};
