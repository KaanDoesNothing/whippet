/**
 * The site's feature flags (decision 0547). `signup` gates the sign-up section of the home page and its server
 * route. It is off until it is turned on: in the DevTools' Flags tab under `whippet dev`, with `setFlag()`, or with
 * `whippet flags set signup on` once flags live in shared storage.
 */
import { defineFlags, type FlagsOf } from "whippet-lang/flags";

export const flags = defineFlags({
  signup: { default: false, description: "The sign-up section on the home page" },
});

// `ctx.flags.signup` is a typed boolean in pages, components and server routes.
declare module "whippet-lang" {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- filled by declaration merging.
  interface Flags extends FlagsOf<typeof flags> {}
}
