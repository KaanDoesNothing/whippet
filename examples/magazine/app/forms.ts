/**
 * The magazine's two forms. Both are plain posts to a server route, so they work without JavaScript; the route
 * checks the fields with the form, and a refused post goes back to the page with the messages and values.
 */
import { t } from "elysia";
import { defineForm } from "whippet-lang/forms";
import { translate } from "whippet-lang/i18n";

const messages = {
  // Functions, so each message is read in the visitor's language when the form is checked.
  "*": { required: () => translate("form.required") },
  email: { format: () => translate("form.email") },
};

export const contact = defineForm(
  t.Object({
    name: t.String({ minLength: 1, maxLength: 100 }),
    email: t.String({ format: "email", maxLength: 254 }),
    message: t.String({ minLength: 10, maxLength: 4000 }),
  }),
  { name: "contact", messages: { ...messages, message: { minLength: () => translate("contact.tooShort") } } },
);

export const newsletter = defineForm(t.Object({ email: t.String({ format: "email", maxLength: 254 }) }), {
  name: "newsletter",
  messages,
});
