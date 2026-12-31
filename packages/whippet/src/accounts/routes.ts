/**
 * The routes of the accounts system (decision 0566): a page and a form post per step, all plain HTML forms that
 * work without JavaScript. The plugin registers them; a page the app has at the same path wins over the built-in
 * one, and the posts stay.
 */
import { join } from "node:path";
import { retryResponse } from "../forms/flash";
import { providePage } from "../router/page";
import type { FieldErrors } from "../live/types";
import type { ResolvedContext } from "../session/types";
import { accountForms } from "./forms";
import type { AccountsRoute } from "./options";
import type { Accounts, Outcome } from "./runtime";
import { authState } from "./runtime";
import type { AccountUser } from "./types";

/**
 * One route for the plugin to register.
 *
 * @example
 * ```ts
 * for (const route of accountsRoutes(accounts, options)) app.route(route.method, route.path, …);
 * ```
 */
export interface AccountsRouteSpec {
  readonly method: "GET" | "POST";
  readonly path: string;
  /** For `GET` pages: the built-in page file, rendered like a file route. */
  readonly page?: string;
  readonly handle?: (input: AccountsRouteInput) => Promise<Response>;
}

/**
 * What a route handler receives from the plugin.
 *
 * @example
 * ```ts
 * const input: AccountsRouteInput = { request, ctx, address: "203.0.113.7" };
 * ```
 */
export interface AccountsRouteInput {
  readonly request: Request;
  readonly ctx: ResolvedContext;
  readonly address: string;
}

const PAGES = join(import.meta.dir, "pages");

// Imported here, not from disk at run time, so `whippet build` bundles them like the app's own pages.
// Imported by literal paths, not read from disk by the page loader, so `whippet build` bundles them like the app's
// own pages; and only when the app turns accounts on, after the `.whip` loader is registered.
const PAGE_MODULES: Partial<Readonly<Record<AccountsRoute, readonly [string, () => Promise<object>]>>> = {
  signIn: ["SignIn.whip", () => import("./pages/SignIn.whip")],
  signUp: ["SignUp.whip", () => import("./pages/SignUp.whip")],
  forgotPassword: ["ForgotPassword.whip", () => import("./pages/ForgotPassword.whip")],
  resetPassword: ["ResetPassword.whip", () => import("./pages/ResetPassword.whip")],
  settings: ["Settings.whip", () => import("./pages/Settings.whip")],
  magicLink: ["MagicLink.whip", () => import("./pages/MagicLink.whip")],
  code: ["Code.whip", () => import("./pages/Code.whip")],
};

/** The built-in layout, for apps without a root `_layout.whip`. */
export const AUTH_LAYOUT = join(PAGES, "AuthLayout.whip");

/** Hands the built-in pages to the page loader; called once accounts are on. */
function providePages(): void {
  providePage(AUTH_LAYOUT, import("./pages/AuthLayout.whip"));
  for (const [file, load] of Object.values(PAGE_MODULES)) providePage(join(PAGES, file), load());
}

const see = (to: string): Response =>
  new Response(null, { status: 303, headers: { location: to, "cache-control": "no-store" } });

const tooMany = (seconds: number): Response =>
  new Response("Too many attempts. Try again later.", {
    status: 429,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "retry-after": String(seconds),
      "cache-control": "no-store",
    },
  });

/**
 * The routes for one app's accounts: built-in pages first, then the form posts. `crossSite` refuses cross-site
 * posts whatever the app's `crossSite` option says: signing in or out from another site is never allowed.
 *
 * @example
 * ```ts
 * const routes = accountsRoutes(accounts, { crossSite });
 * ```
 */
export function accountsRoutes(
  accounts: Accounts,
  options: { readonly crossSite: (request: Request) => Response | undefined },
): AccountsRouteSpec[] {
  const { config } = accounts;
  const paths = config.routes;
  const routes: AccountsRouteSpec[] = [];
  providePages();

  for (const [name, [file]] of Object.entries(PAGE_MODULES)) {
    // Keys of PAGE_MODULES are route names.
    const path = paths[name as AccountsRoute];
    if (path === null) continue;
    if (!config.passwords && (name === "signUp" || name === "forgotPassword" || name === "resetPassword")) continue;
    routes.push({ method: "GET", path, page: join(PAGES, file) });
  }

  /** A form post: the cross-site check, then the step. */
  const post = (path: string | null, handle: (input: AccountsRouteInput) => Promise<Response>): void => {
    if (path === null) return;
    routes.push({
      method: "POST",
      path,
      handle: async (input) => options.crossSite(input.request) ?? handle(input),
    });
  };

  /** Turns an outcome into a response; a retry goes back to `back` with the values the visitor typed. */
  const answer = (
    outcome: Outcome,
    form: string,
    back: string,
    values: Readonly<Record<string, string | readonly string[]>>,
  ): Promise<Response> | Response => {
    if (outcome.kind === "redirect") return see(outcome.to);
    if (outcome.kind === "limited") return tooMany(outcome.retryAfter);
    return retryResponse(form, back, { values, errors: outcome.errors });
  };

  const signedIn = (ctx: ResolvedContext): AccountUser | null => {
    const state = authState(ctx);
    // Only a browser session may change the account; an API token may not.
    return state.via === "session" ? state.user : null;
  };

  const signInPath = paths.signIn;
  if (config.passwords) {
    post(signInPath, async ({ request, ctx, address }) => {
      const form = accountForms.signIn;
      const result = await form.parse(request);
      const email = result.ok ? result.data.email : String(result.values.email ?? "");
      const wait = await accounts.limited(address, email, "sign-in");
      if (wait > 0) return tooMany(wait);
      if (!result.ok) return form.retry(result, signInPath ?? "/");
      const outcome = await accounts.signIn(
        { request, ctx },
        { email: result.data.email, password: result.data.password, remember: result.data.remember === "on" },
      );
      return answer(outcome, form.name, signInPath ?? "/", result.values);
    });

    const signUpPath = paths.signUp;
    post(signUpPath, async ({ request, ctx, address }) => {
      const form = accountForms.signUp;
      const wait = await accounts.limited(address, null, "sign-up");
      if (wait > 0) return tooMany(wait);
      const result = await form.parse(request);
      if (!result.ok) return form.retry(result, signUpPath ?? "/");
      if (result.data.password.length < config.minPasswordLength) {
        return form.retry(result, signUpPath ?? "/", {
          password: `Use at least ${String(config.minPasswordLength)} characters.`,
        });
      }
      const outcome = await accounts.signUp({ request, ctx }, result.data);
      return answer(outcome, form.name, signUpPath ?? "/", result.values);
    });

    const forgotPath = paths.forgotPassword;
    post(forgotPath, async ({ request, ctx, address }) => {
      const form = accountForms.forgot;
      const result = await form.parse(request);
      const wait = await accounts.limited(address, result.ok ? result.data.email : null, "reset");
      if (wait > 0) return tooMany(wait);
      if (!result.ok) return form.retry(result, forgotPath ?? "/");
      const outcome = await accounts.forgotPassword({ request, ctx }, { email: result.data.email });
      return answer(outcome, form.name, forgotPath ?? "/", result.values);
    });

    const resetPath = paths.resetPassword;
    post(resetPath, async ({ request, ctx, address }) => {
      const form = accountForms.reset;
      const wait = await accounts.limited(address, null, "reset");
      if (wait > 0) return tooMany(wait);
      const result = await form.parse(request);
      const back = (token: string) => `${resetPath ?? "/"}?${new URLSearchParams({ token }).toString()}`;
      if (!result.ok) return form.retry(result, resetPath ?? "/");
      if (result.data.password.length < config.minPasswordLength) {
        return form.retry(result, back(result.data.token), {
          password: `Use at least ${String(config.minPasswordLength)} characters.`,
        });
      }
      const outcome = await accounts.resetPassword({ request, ctx }, result.data.token, result.data.password);
      return answer(outcome, form.name, back(result.data.token), {});
    });
  }

  for (const provider of config.providers.values()) {
    if (signInPath === null) break;
    const path = `${signInPath}/${provider.id}`;
    post(path, async ({ request, ctx, address }) => {
      const result = await accountForms.provider.parse(request);
      const fields: Record<string, string> = {};
      for (const [key, value] of Object.entries(result.ok ? result.data : {})) {
        if (typeof value === "string") fields[key] = value;
      }
      const wait = await accounts.limited(address, fields.email ?? null, `provider:${provider.id}`);
      if (wait > 0) return tooMany(wait);
      if (!result.ok) return accountForms.provider.retry(result, signInPath);
      const outcome = await accounts.signInWithProvider({ request, ctx }, provider, fields);
      // A failed code goes back to the code page for the same address.
      const back =
        provider.id === "email-code" && fields.code !== undefined && paths.code !== null
          ? `${paths.code}?${new URLSearchParams({ email: fields.email ?? "" }).toString()}`
          : signInPath;
      return answer(outcome, accountForms.provider.name, back, result.values);
    });
  }

  post(paths.signOut, async ({ request, ctx }) =>
    answer(await accounts.signOut({ request, ctx }, false), "empty", "/", {}),
  );

  const verifyPath = paths.verifyEmail;
  if (verifyPath !== null) {
    routes.push({
      method: "GET",
      path: verifyPath,
      handle: async ({ request, ctx, address }) => {
        const wait = await accounts.limited(address, null, "verify");
        if (wait > 0) return tooMany(wait);
        const token = new URL(request.url).searchParams.get("token") ?? "";
        return answer(await accounts.verifyEmail({ request, ctx }, token), "empty", "/", {});
      },
    });
  }

  const settings = paths.settings;
  if (settings !== null) {
    /** A settings post: a signed-in browser, a rate limit, and the current password where the step needs it. */
    const settingsPost = (
      sub: string,
      handle: (input: AccountsRouteInput, user: AccountUser) => Promise<Response>,
    ): void => {
      post(`${settings}/${sub}`, async (input) => {
        const user = signedIn(input.ctx);
        if (user === null) return see(input.ctx.session.loginPath);
        const wait = await accounts.limited(input.address, user.email, "settings");
        if (wait > 0) return tooMany(wait);
        return handle(input, user);
      });
    };
    const wrongPassword: FieldErrors = { current: "That is not your current password." };

    settingsPost("email", async ({ request, ctx }, user) => {
      const form = accountForms.changeEmail;
      const result = await form.parse(request);
      if (!result.ok) return form.retry(result, settings);
      if (!(await accounts.confirmPassword({ request, ctx }, user, result.data.current ?? ""))) {
        return form.retry(result, settings, wrongPassword);
      }
      return answer(
        await accounts.changeEmail({ request, ctx }, user, result.data.email),
        form.name,
        settings,
        result.values,
      );
    });
    if (config.passwords) {
      settingsPost("password", async ({ request, ctx }, user) => {
        const form = accountForms.changePassword;
        const result = await form.parse(request);
        if (!result.ok) return form.retry(result, settings);
        if (!(await accounts.confirmPassword({ request, ctx }, user, result.data.current ?? ""))) {
          return form.retry(result, settings, wrongPassword);
        }
        if (result.data.password.length < config.minPasswordLength) {
          return form.retry(result, settings, {
            password: `Use at least ${String(config.minPasswordLength)} characters.`,
          });
        }
        return answer(
          await accounts.changePassword({ request, ctx }, user, result.data.password),
          form.name,
          settings,
          {},
        );
      });
    }
    settingsPost("delete", async ({ request, ctx }, user) => {
      const form = accountForms.deleteAccount;
      const result = await form.parse(request);
      if (!result.ok) return form.retry(result, settings);
      if (result.data.confirm.trim().toLowerCase() !== user.email) {
        return form.retry(result, settings, { confirm: "Type your email address to confirm." });
      }
      if (!(await accounts.confirmPassword({ request, ctx }, user, result.data.current ?? ""))) {
        return form.retry(result, settings, wrongPassword);
      }
      return answer(await accounts.deleteAccount({ request, ctx }, user), form.name, settings, {});
    });
    settingsPost("sign-out-everywhere", async ({ request, ctx }) =>
      answer(await accounts.signOut({ request, ctx }, true), "empty", settings, {}),
    );
    settingsPost("verify", async ({ request, ctx }, user) =>
      answer(await accounts.resendVerification({ request, ctx }, user), "empty", settings, {}),
    );
    if (config.apiTokens !== null) {
      settingsPost("tokens", async ({ request }, user) => {
        const form = accountForms.createToken;
        const result = await form.parse(request);
        if (!result.ok) return form.retry(result, settings);
        const days = result.data.days === undefined || result.data.days === "" ? null : Number(result.data.days);
        const secret = await accounts.createApiToken(user, {
          name: result.data.name,
          scopes: result.data.scopes ?? [],
          days: days === 0 ? null : days,
        });
        // Shown once on the next page, from an encrypted cookie that lasts a minute and only for that page.
        return retryResponse("api-token", settings, { values: { secret }, errors: {} });
      });
      settingsPost("tokens/revoke", async ({ request }, user) => {
        const result = await accountForms.revokeToken.parse(request);
        if (result.ok) await accounts.revokeApiToken(user, result.data.id);
        return see(settings);
      });
    }
  }
  return routes;
}
