/**
 * The `accounts` config option (decision 0560) and its checks at startup. Bounds that keep the protections
 * meaningful (token lifetimes, rate limits) are enforced here, so no option can switch them off.
 */
import type { Component } from "../index";
import { parseDuration, type DurationString } from "../session/duration";
import type { AccountsHandlers, AccountsHooks } from "./hooks";
import type { AuthProvider } from "./providers";
import { memoryAccountStore } from "./store";
import type { AccountStore, AccountUser } from "./types";

/**
 * The routes of the accounts system. Each can move (`signIn: "/login"`) or be turned off (`signUp: false`).
 *
 * @example
 * ```ts
 * const name: AccountsRoute = "signIn";
 * ```
 */
export type AccountsRoute =
  | "signIn"
  | "signUp"
  | "signOut"
  | "forgotPassword"
  | "resetPassword"
  | "verifyEmail"
  | "settings"
  | "magicLink"
  | "code";

/**
 * Where each page lives unless the config moves it.
 *
 * @example
 * ```ts
 * DEFAULT_ROUTES.signIn; // "/auth/sign-in"
 * ```
 */
export const DEFAULT_ROUTES: Readonly<Record<AccountsRoute, string>> = {
  signIn: "/auth/sign-in",
  signUp: "/auth/sign-up",
  signOut: "/auth/sign-out",
  forgotPassword: "/auth/forgot-password",
  resetPassword: "/auth/reset-password",
  verifyEmail: "/auth/verify-email",
  settings: "/auth/settings",
  magicLink: "/auth/magic-link",
  code: "/auth/code",
};

type Duration = number | DurationString;

/**
 * The `accounts` option: `true` for the defaults, or an object. See the "Accounts" guide.
 *
 * @example
 * ```ts
 * const accounts: AccountsOptions = {
 *   store: sqliteAccountStore(db),
 *   routes: { signIn: "/login", signUp: false },
 *   verifyEmail: "required",
 *   providers: [magicLink()],
 * };
 * ```
 */
export interface AccountsOptions {
  /**
   * Where users and tokens live: `sqliteAccountStore(db)`, `postgresAccountStore(db)` or your own. Default: in
   * memory, which is refused in production.
   */
  readonly store?: AccountStore;
  /** Move or turn off routes; the defaults live under `/auth`. */
  readonly routes?: Partial<Readonly<Record<AccountsRoute, string | false>>>;
  /** Where visitors go after signing in, signing up and signing out. Default `"/"`. */
  readonly redirects?: { readonly afterSignIn?: string; readonly afterSignUp?: string; readonly afterSignOut?: string };
  /**
   * Email confirmation: `"optional"` (the default) sends a link but lets the user in, `"required"` lets them sign
   * in only once confirmed, `false` sends nothing.
   */
  readonly verifyEmail?: "optional" | "required" | false;
  /** The shortest password accepted. Default 8, at least 8. */
  readonly minPasswordLength?: number;
  /** Remember me: how long the separate cookie lasts. Default `"30d"`, at most `"400d"`. `false` hides the box. */
  readonly remember?: { readonly maxAge?: Duration } | false;
  /** Personal API tokens: their default and longest lifetime, and the scopes users may give them. */
  readonly apiTokens?: { readonly maxAge?: Duration; readonly scopes?: readonly string[] } | false;
  /** Lifetimes of links and codes; each has a ceiling (reset 1 day, verify 7 days, link and code 1 hour). */
  readonly tokens?: {
    readonly reset?: Duration;
    readonly verify?: Duration;
    readonly magicLink?: Duration;
    readonly code?: Duration;
  };
  /** Attempts per address and per client in each window. Default 10 in `"15m"`; it can be stricter, never off. */
  readonly rateLimit?: { readonly window?: Duration; readonly max?: number };
  /** Extra session fields for a signed-in user, such as `{ name: user.name }`. `userId` is always set. */
  readonly session?: (user: AccountUser) => Readonly<Record<string, unknown>>;
  /** Extra sign-in methods next to passwords: `magicLink()`, `emailCode()`, or `defineAuthProvider(...)`. */
  readonly providers?: readonly AuthProvider[];
  /** Hooks around each step. */
  readonly hooks?: AccountsHooks;
  /** Replacements for built-in pieces. */
  readonly handlers?: Partial<AccountsHandlers>;
  /** Your own email components instead of the built-in ones. Each receives `{ name, link }` or `{ name, code }`. */
  readonly emails?: Partial<
    Readonly<
      Record<"reset" | "verify" | "magicLink", Component<{ readonly name: string; readonly link: string }>> &
        Record<"code", Component<{ readonly name: string; readonly code: string }>>
    >
  >;
  /** Turns off password sign-in and sign-up, for apps that use only providers. Default `true`. */
  readonly passwords?: boolean;
}

/**
 * The checked option.
 *
 * @example
 * ```ts
 * const config = resolveAccounts(true, { production: false });
 * ```
 */
export interface AccountsConfig {
  readonly store: AccountStore;
  readonly routes: Readonly<Record<AccountsRoute, string | null>>;
  readonly redirects: { readonly afterSignIn: string; readonly afterSignUp: string; readonly afterSignOut: string };
  readonly verifyEmail: "optional" | "required" | false;
  readonly minPasswordLength: number;
  /** Seconds, or `null` without remember me. */
  readonly rememberFor: number | null;
  readonly apiTokens: { readonly maxAge: number; readonly scopes: readonly string[] } | null;
  /** Seconds. */
  readonly tokens: {
    readonly reset: number;
    readonly verify: number;
    readonly magicLink: number;
    readonly code: number;
  };
  readonly rateLimit: { readonly window: number; readonly max: number };
  readonly session: (user: AccountUser) => Readonly<Record<string, unknown>>;
  readonly providers: ReadonlyMap<string, AuthProvider>;
  readonly hooks: AccountsHooks;
  readonly handlers: Partial<AccountsHandlers>;
  readonly emails: NonNullable<AccountsOptions["emails"]>;
  readonly passwords: boolean;
}

function fail(key: string, problem: string, fix: string): never {
  throw new Error(`whippet: accounts.${key}: ${problem}. ${fix}.`);
}

function bounded(value: Duration | undefined, fallback: Duration, ceiling: number, key: string): number {
  const seconds = parseDuration(value ?? fallback, `accounts.${key}`);
  if (seconds > ceiling) fail(key, `${String(value)} is longer than allowed`, `Use at most ${String(ceiling)} seconds`);
  return seconds;
}

const DAY = 86_400;

function localPath(value: string | undefined, fallback: string, key: string): string {
  const path = value ?? fallback;
  if (!path.startsWith("/") || path.startsWith("//"))
    fail(key, `${JSON.stringify(path)} is not a path`, 'Write a path such as "/"');
  return path;
}

/**
 * Checks the `accounts` option and fills in the defaults. A bad value stops startup with one plain message.
 *
 * @example
 * ```ts
 * resolveAccounts({ routes: { signIn: "/login" } }, { production: false }).routes.signIn; // "/login"
 * ```
 */
export function resolveAccounts(option: true | AccountsOptions, env: { readonly production: boolean }): AccountsConfig {
  const options: AccountsOptions = option === true ? {} : option;
  if (options.store === undefined && env.production) {
    fail(
      "store",
      "is missing in production, where a memory store would lose every account on restart",
      "Pass sqliteAccountStore(db), postgresAccountStore(db) or your own store",
    );
  }
  // A copy that may hold `null` for routes turned off.
  const routes = { ...DEFAULT_ROUTES } as Record<AccountsRoute, string | null>;
  const seen = new Set<string>();
  // Object.keys types its result as string[]; these are the record's own keys.
  for (const name of Object.keys(DEFAULT_ROUTES) as AccountsRoute[]) {
    const given = options.routes?.[name];
    const path = given === false ? null : (given ?? DEFAULT_ROUTES[name]);
    if (path !== null) {
      if (!/^\/[\w\-./]*$/.test(path) || path.includes("//") || path.endsWith("/")) {
        fail(`routes.${name}`, `${JSON.stringify(path)} is not a plain path`, 'Write a path such as "/login"');
      }
      if (seen.has(path)) fail(`routes.${name}`, `${path} is used twice`, "Give each route its own path");
      seen.add(path);
    }
    routes[name] = path;
  }
  const min = options.minPasswordLength ?? 8;
  if (!Number.isSafeInteger(min) || min < 8 || min > 128) {
    fail("minPasswordLength", `${String(min)} is not between 8 and 128`, "Use 8 or more");
  }
  const max = options.rateLimit?.max ?? 10;
  if (!Number.isSafeInteger(max) || max < 1 || max > 100) {
    fail("rateLimit.max", `${String(max)} is not between 1 and 100`, "Use a small number such as 10");
  }
  const providers = new Map<string, AuthProvider>();
  for (const provider of options.providers ?? []) {
    if (providers.has(provider.id))
      fail("providers", `"${provider.id}" is listed twice`, "Give each provider its own id");
    providers.set(provider.id, provider);
  }
  return {
    store: options.store ?? memoryAccountStore(),
    routes,
    redirects: {
      afterSignIn: localPath(options.redirects?.afterSignIn, "/", "redirects.afterSignIn"),
      afterSignUp: localPath(options.redirects?.afterSignUp, "/", "redirects.afterSignUp"),
      afterSignOut: localPath(options.redirects?.afterSignOut, "/", "redirects.afterSignOut"),
    },
    verifyEmail: options.verifyEmail ?? "optional",
    minPasswordLength: min,
    rememberFor:
      options.remember === false ? null : bounded(options.remember?.maxAge, "30d", 400 * DAY, "remember.maxAge"),
    apiTokens:
      options.apiTokens === false
        ? null
        : {
            maxAge: bounded(options.apiTokens?.maxAge, "90d", 366 * DAY, "apiTokens.maxAge"),
            scopes: options.apiTokens?.scopes ?? [],
          },
    tokens: {
      reset: bounded(options.tokens?.reset, "1h", DAY, "tokens.reset"),
      verify: bounded(options.tokens?.verify, "2d", 7 * DAY, "tokens.verify"),
      magicLink: bounded(options.tokens?.magicLink, "15m", 3600, "tokens.magicLink"),
      code: bounded(options.tokens?.code, "10m", 3600, "tokens.code"),
    },
    rateLimit: { window: bounded(options.rateLimit?.window, "15m", DAY, "rateLimit.window"), max },
    session: options.session ?? (() => ({})),
    providers,
    hooks: options.hooks ?? {},
    handlers: options.handlers ?? {},
    emails: options.emails ?? {},
    passwords: options.passwords ?? true,
  };
}
