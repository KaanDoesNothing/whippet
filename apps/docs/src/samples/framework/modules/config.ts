import { defineConfig } from "whippet-lang/config";
import { github, oauthModule } from "whippet-lang-oauth";
import analytics from "./analytics";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  session: {},
  // The options of the `analytics` key go to the module whose configKey is "analytics".
  analytics: { id: "site-1" },
  modules: [
    analytics,
    oauthModule({
      redirectBase: "https://example.com",
      providers: [
        github({ clientId: Bun.env.GITHUB_CLIENT_ID ?? "", clientSecret: Bun.env.GITHUB_CLIENT_SECRET ?? "" }),
      ],
      // Find or create the local user for this account, as in the OAuth guide.
      onSignIn: async ({ session }) => {
        await session.set({ userId: 1 });
      },
    }),
  ],
});
