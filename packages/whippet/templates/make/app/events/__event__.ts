/** The event `__event__`. `await emit(__eventCamel__, { id })` runs its listeners in app/listeners. */
import { t } from "elysia";
import { defineEvent } from "whippet-lang/events";

export const __eventCamel__ = defineEvent("__event__", t.Object({ id: t.Integer() }));
