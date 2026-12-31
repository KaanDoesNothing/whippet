/**
 * How the Elysia plugin turns the `accounts` option on (decision 0560): checks at startup, who each request is
 * from, and the routes to register. Kept here so `elysia.ts` only calls three functions.
 */
import type { Context as ElysiaContext } from "elysia";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { MIDDLEWARE_FILE, type PageEntry, type PageTable } from "../router/scan";
import { checkSecret } from "../server/keys";
import type { ResolvedContext } from "../session/types";
import { resolveAccounts, type AccountsOptions } from "./options";
import { AUTH_LAYOUT, accountsRoutes, type AccountsRouteSpec } from "./routes";
import { configureAccounts, createAccounts, type Accounts, type CookieAccess } from "./runtime";

/**
 * The plugin options the accounts system reads.
 *
 * @example
 * ```ts
 * const input: AccountsPluginOptions = { accounts: true, secret, session: {}, email: { from: "hi@acme.test" } };
 * ```
 */
export interface AccountsPluginOptions {
  readonly accounts?: boolean | AccountsOptions;
  readonly secret: string | readonly string[];
  readonly session?: object;
  readonly email?: object;
  readonly site?: { readonly url: string };
}

/**
 * The accounts system as the plugin uses it.
 *
 * @example
 * ```ts
 * const setup = accountsSetup(options, { production, log });
 * ```
 */
export interface AccountsSetup {
  readonly runtime: Accounts;
  /** The sign-in path, the default of `auth.loginPath`. */
  readonly loginPath: string | null;
  attach(ctx: ResolvedContext, request: Request, cookie: ElysiaContext["cookie"], address: string): Promise<void>;
  /** Built-in pages the app does not replace, as file routes, and the other routes. */
  routes(
    table: PageTable | null,
    crossSite: (request: Request) => Response | undefined,
  ): { readonly pages: readonly PageEntry[]; readonly handlers: readonly AccountsRouteSpec[] };
}

function fail(key: string, problem: string, fix: string): never {
  throw new Error(`whippet: ${key}: ${problem}. ${fix}.`);
}

/**
 * Checks the `accounts` option and creates the runtime, or answers `null` when the option is off.
 *
 * @example
 * ```ts
 * const setup = accountsSetup({ accounts: true, secret, session: {}, email }, { production: false, log });
 * ```
 */
export function accountsSetup(
  options: AccountsPluginOptions,
  env: { readonly production: boolean; readonly log: (error: unknown, id: string) => void },
): AccountsSetup | null {
  if (options.accounts === undefined || options.accounts === false) {
    configureAccounts(null);
    return null;
  }
  const config = resolveAccounts(options.accounts, { production: env.production });
  if (options.session === undefined) {
    fail("accounts", "needs sessions", "Add `session: {}` (or a session store) to whippet.config.ts");
  }
  const handlers = config.handlers;
  const sends =
    handlers.sendResetEmail !== undefined &&
    (config.verifyEmail === false || handlers.sendVerificationEmail !== undefined);
  if (options.email === undefined && !sends) {
    fail(
      "accounts",
      "sends reset and confirmation links by email, but there is no `email` option",
      'Add `email: { from: "you@example.com" }`, or replace the sendResetEmail and sendVerificationEmail handlers',
    );
  }
  if (env.production && options.site === undefined) {
    // Links in emails must not be built from the request's Host header, which a visitor can choose.
    fail(
      "accounts",
      "needs `site.url` in production, for the links in its emails",
      'Add `site: { url: "https://example.com" }`',
    );
  }
  const runtime = createAccounts(config, {
    secret: checkSecret(options.secret)[0] ?? "",
    production: env.production,
    siteUrl: options.site === undefined ? null : options.site.url.replace(/\/$/, ""),
    log: env.log,
  });
  configureAccounts(runtime);
  const secure = env.production;

  return {
    runtime,
    loginPath: config.routes.signIn,
    attach(ctx, request, cookie, address) {
      const flags = { httpOnly: true, sameSite: "lax", path: "/", secure } as const;
      const cookies: CookieAccess = {
        get: (name) => {
          // Elysia turns values that look like JSON into objects; a remember cookie never does.
          const value = cookie[name]?.value;
          return typeof value === "string" ? value : undefined;
        },
        set: (name, value, maxAge) => cookie[name]?.set({ ...flags, value, maxAge }),
        remove: (name) => cookie[name]?.set({ ...flags, value: "", maxAge: 0, expires: new Date(0) }),
      };
      return runtime.attach(ctx, request, cookies, address);
    },
    routes(table, crossSite) {
      const all = accountsRoutes(runtime, { crossSite });
      const taken = new Set(table?.pages.map((entry) => entry.path) ?? []);
      const rootLayout = table === null ? null : join(table.dir, "_layout.whip");
      const rootMiddleware = table === null ? null : join(table.dir, MIDDLEWARE_FILE);
      const layouts = rootLayout !== null && existsSync(rootLayout) ? [rootLayout] : [AUTH_LAYOUT];
      const middleware = rootMiddleware !== null && existsSync(rootMiddleware) ? [rootMiddleware] : [];
      const pages: PageEntry[] = [];
      const handlers: AccountsRouteSpec[] = [];
      for (const route of all) {
        if (route.page !== undefined) {
          // The app's own page at the same path wins (decision 0566).
          if (!taken.has(route.path))
            pages.push({ path: route.path, file: route.page, layouts, rest: null, middleware });
        } else {
          handlers.push(route);
        }
      }
      return { pages, handlers };
    },
  };
}
