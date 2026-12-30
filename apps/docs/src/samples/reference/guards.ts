import { redirect, type ResolvedContext } from "whippet-lang";

// Sends signed-out visitors to the sign-in page. A guard throws to stop; it returns nothing.
export function requireSignedIn(ctx: ResolvedContext): void {
  if (ctx.session.data === null) throw redirect("/login");
}
