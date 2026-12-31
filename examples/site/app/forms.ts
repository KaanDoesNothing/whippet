/**
 * The site's forms (decisions 0450 to 0456). Each schema is used twice: by the plain post that works without
 * JavaScript (app/api/contact.ts, app/api/avatar.ts) and by the live action of the same form, so both refuse the
 * same values with the same messages.
 */
import { t } from "elysia";
import { defineForm, upload } from "whippet-lang/forms";
import { translate } from "whippet-lang/i18n";

export const contact = defineForm(
  t.Object({
    name: t.String({ minLength: 1, maxLength: 100 }),
    email: t.String({ format: "email", maxLength: 254 }),
    message: t.String({ minLength: 10, maxLength: 2000 }),
  }),
  {
    name: "contact",
    // Messages are functions, so they are read in the visitor's language when the form is checked.
    messages: {
      "*": { required: () => translate("form.required") },
      message: { minLength: () => translate("contact.tooShort") },
    },
  },
);

export const avatar = defineForm(
  t.Object({ avatar: upload({ maxSize: "1mb", types: ["image/png", "image/jpeg", "image/webp"] }) }),
  { name: "avatar" },
);

export const signup = defineForm(
  t.Object({
    name: t.String({ minLength: 1, maxLength: 100 }),
    email: t.String({ format: "email", maxLength: 254 }),
  }),
  { name: "signup", messages: { "*": { required: () => translate("form.required") } } },
);
