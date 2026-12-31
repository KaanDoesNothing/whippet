// app/flags.ts
import { defineFlags, type FlagsOf } from "whippet-lang/flags";

export const flags = defineFlags({
  newCheckout: {
    default: false,
    // On for a stable 20% of identities, always for admins, never for user-13.
    rollout: { percent: 20 },
    allow: ["admin"],
    deny: ["user-13"],
    description: "The one-page checkout",
  },
  darkLaunch: { default: true, public: true },
});

// `ctx.flags.newCheckout` is a typed boolean everywhere.
declare module "whippet-lang" {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- filled by declaration merging.
  interface Flags extends FlagsOf<typeof flags> {}
}
