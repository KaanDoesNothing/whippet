/**
 * The site's own Elysia routes (decision 0130). `whippet dev` and `whippet start` apply this file to the app;
 * `examples/dropin` applies the same function to its own app, so both behave the same. Signing in and out now
 * comes from `accounts` in `whippet.config.ts` (decision 0569), so there is nothing to add here yet.
 */
import { defineServer } from "whippet-lang/app";

export default defineServer((app) => app);
