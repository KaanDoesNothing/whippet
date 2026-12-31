/** The test project's form: the same schema for the plain post and a live action. */
import { t } from "elysia";
import { defineForm, upload } from "../../../../src/forms/index";

export const contact = defineForm(
  t.Object({
    name: t.String({ minLength: 1, maxLength: 20 }),
    email: t.String({ format: "email" }),
    password: t.Optional(t.String()),
    avatar: t.Optional(upload({ types: ["image/png"] })),
  }),
  { name: "contact" },
);
