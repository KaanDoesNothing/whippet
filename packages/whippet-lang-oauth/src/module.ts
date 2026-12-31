/**
 * The module form of the package (decision 0439): `modules: [oauthModule({ ... })]` in `whippet.config.ts` mounts
 * the same routes as `app.use(oauth({ ... }))`, after the Whippet plugin, with the app's `secret` by default.
 */
import { defineModule } from "whippet-lang/modules";
import { oauth, type OAuthOptions } from "./plugin";

/**
 * Options of {@link oauthModule}: those of `oauth()`, with `secret` taken from the config when left out.
 *
 * @example
 * ```ts
 * const options: OAuthModuleOptions = { redirectBase: "https://example.com", providers: [], onSignIn: () => "/" };
 * ```
 */
export type OAuthModuleOptions = Omit<OAuthOptions, "secret"> & { readonly secret?: OAuthOptions["secret"] };

/**
 * Sign-in with OAuth as a Whippet module. Its config key is `oauth`, so options may also be written there.
 *
 * @example
 * ```ts
 * // whippet.config.ts
 * import { defineConfig } from "whippet-lang/config";
 * import { github, oauthModule } from "whippet-lang-oauth";
 *
 * export default defineConfig({
 *   secret: Bun.env.WHIPPET_SECRET ?? "",
 *   session: {},
 *   modules: [
 *     oauthModule({
 *       redirectBase: "https://example.com",
 *       providers: [github({ clientId: Bun.env.GITHUB_CLIENT_ID ?? "", clientSecret: Bun.env.GITHUB_CLIENT_SECRET ?? "" })],
 *       onSignIn: async ({ profile, session }) => {
 *         await session.set({ userId: profile.id });
 *       },
 *     }),
 *   ],
 * });
 * ```
 */
export const oauthModule = defineModule<OAuthModuleOptions>({
  meta: { name: "whippet-lang-oauth", configKey: "oauth" },
  setup(options, whippet) {
    whippet.addPlugin(oauth({ ...options, secret: options.secret ?? whippet.config.secret }));
  },
});
