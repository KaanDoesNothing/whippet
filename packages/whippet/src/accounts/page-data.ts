/**
 * What the built-in pages read in their `@route` (decision 0566). Apps that replace a page with their own
 * `app/pages/auth/*.whip` may use the same function: `accountsPage(ctx)` from `whippet-lang/accounts`.
 */
import { submittedFor } from "../forms/flash";
import type { ResolvedContext } from "../session/types";
import type { Notice, ProviderField } from "./providers";
import { accountsRuntime } from "./runtime";
import type { AccountUser } from "./types";
import { currentUser } from "./user";

const NOTICES: Readonly<Record<Notice, string>> = {
  "check-email": "Check your email: we sent you a link to confirm your address.",
  "link-sent": "If an account uses that address, a sign-in link is on its way. Check your email.",
  "code-sent": "If an account uses that address, a code is on its way. Enter it below.",
  "reset-sent": "If an account uses that address, a link to reset the password is on its way. Check your email.",
  "link-expired": "That link has expired or was already used. Ask for a new one.",
  "email-verified": "Your email address is confirmed.",
  "email-change-sent": "We sent a link to the new address. The change takes effect once you open it.",
  "password-changed": "Your password is changed. Other devices are signed out.",
  "signed-out": "You are signed out.",
  "signed-out-everywhere": "You are signed out on every device.",
  "account-deleted": "Your account is deleted.",
  "verification-sent": "We sent a new confirmation link. Check your email.",
};

/**
 * The text of a notice code from a `?notice=` query, or `null` for anything else.
 *
 * @example
 * ```ts
 * noticeText("reset-sent"); // "If an account uses that address, …"
 * ```
 */
export function noticeText(code: unknown): string | null {
  // Object.hasOwn proved `code` is a key of NOTICES.
  return typeof code === "string" && Object.hasOwn(NOTICES, code) ? NOTICES[code as Notice] : null;
}

/**
 * Everything a sign-in, sign-up or settings page shows that comes from the config.
 *
 * @example
 * ```ts
 * const page: AccountsPage = accountsPage(ctx);
 * ```
 */
export interface AccountsPage {
  /** The routes, `null` when turned off. */
  readonly paths: Readonly<Record<string, string | null>>;
  readonly passwords: boolean;
  readonly remember: boolean;
  readonly minPasswordLength: number;
  /** Listed providers, each with the path its form posts to. */
  readonly providers: readonly {
    readonly id: string;
    readonly label: string;
    readonly action: string;
    readonly fields: readonly ProviderField[];
  }[];
  readonly user: AccountUser | null;
  /** The scopes users may give API tokens; empty means tokens are on without scopes. `null` when tokens are off. */
  readonly scopes: readonly string[] | null;
}

/**
 * The accounts settings a page needs, for the built-in pages and your own.
 *
 * @example
 * ```ts
 * // app/pages/auth/sign-in.whip
 * @route
 *   load accounts = accountsPage(ctx)
 * ```
 */
export function accountsPage(ctx: ResolvedContext | object): AccountsPage {
  const runtime = accountsRuntime();
  const config = runtime.config;
  const signIn = config.routes.signIn;
  return {
    paths: config.routes,
    passwords: config.passwords,
    remember: config.rememberFor !== null,
    minPasswordLength: config.minPasswordLength,
    providers: [...config.providers.values()]
      .filter((provider) => provider.listed && signIn !== null)
      .map((provider) => ({
        id: provider.id,
        label: provider.label,
        action: `${signIn ?? ""}/${provider.id}`,
        fields: provider.fields,
      })),
    user: currentUser(ctx),
    scopes: config.apiTokens?.scopes ?? null,
  };
}

/**
 * The signed-in user's API tokens (never their secrets) and the secret of one just created, shown once.
 *
 * @example
 * ```ts
 * @route
 *   load tokens = await apiTokensPage(ctx)
 * ```
 */
export async function apiTokensPage(ctx: object): Promise<{
  readonly tokens: readonly {
    readonly id: string;
    readonly name: string;
    readonly scopes: readonly string[];
    readonly expires: string | null;
    readonly lastUsed: string | null;
  }[];
  readonly created: string | null;
}> {
  const user = currentUser(ctx);
  if (user === null) return { tokens: [], created: null };
  const day = (time: number | null) => (time === null ? null : new Date(time).toISOString().slice(0, 10));
  const tokens = (await accountsRuntime().listApiTokens(user)).map((token) => ({
    id: token.hash,
    name: token.name ?? "",
    scopes: token.scopes,
    expires: day(token.expiresAt),
    lastUsed: day(token.lastUsedAt),
  }));
  const created = (await submittedFor("api-token")).values.secret;
  return { tokens, created: typeof created === "string" ? created : null };
}
