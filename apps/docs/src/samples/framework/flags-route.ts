// app/api/checkout-version.ts
import type { ApiContext } from "whippet-lang/app";
import { publicFlags, setFlag } from "whippet-lang/flags";

export function GET({ ctx }: ApiContext) {
  // Only flags marked `public` are in publicFlags() and in JSON.
  if (ctx.flags.newCheckout) return { version: 2, flags: publicFlags(ctx) };
  return { version: 1 };
}

// Turn a flag on for everyone, off for one identity, then back to its rules:
export async function POST() {
  await setFlag("newCheckout", true);
  await setFlag("newCheckout", false, { identity: "user-42" });
  await setFlag("newCheckout", null);
  return { ok: true };
}
