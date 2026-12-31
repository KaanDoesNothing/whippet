// app/events.ts
import { t } from "elysia";
import { defineEvent } from "whippet-lang/events";

export const userRegistered = defineEvent(
  "user.registered",
  t.Object({ userId: t.Number(), name: t.String(), email: t.String() }),
);
