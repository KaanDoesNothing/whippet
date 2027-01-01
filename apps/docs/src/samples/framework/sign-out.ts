// sign-out.ts, next to server.ts: routes that need the session, written once for any app that uses the plugin
import type { WhippetApp } from "whippet-lang/app";

export const signOut = (app: WhippetApp) =>
  app.post("/logout", async ({ session, redirect }) => {
    await session.clear();
    return redirect("/", 303);
  });
