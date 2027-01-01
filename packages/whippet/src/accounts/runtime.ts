/**
 * The accounts system at run time (decisions 0560 to 0565): who the visitor is, and every step that changes it.
 * The plugin creates one per app; routes call its steps, pages and server routes read `currentUser(ctx)`.
 *
 * Protections live here, around the handlers, so a replaced handler cannot remove them: the session id is
 * renewed on every sign-in, failures take as long as a password check and show one message, tokens are hashed,
 * single-use, expiring and compared in constant time, and attempts are counted before any handler runs.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { verifyPassword as builtInVerify, hashPassword as builtInHash, addressKey } from "../auth";
import { sendEmail } from "../email/mailer";
import type { FieldErrors } from "../live/types";
import type { Session } from "../index";
import type { ResolvedContext } from "../session/types";
import { isApiPath } from "../router/api-scan";
import { windowCounter } from "../storage/counter";
import {
  afterRedirect,
  beforeOutcome,
  type AccountsEvent,
  type AccountsHandlers,
  type HandlerEvent,
  type SignInInput,
  type SignInMethod,
  type SignUpInput,
} from "./hooks";
import type { AccountsConfig } from "./options";
import type { AuthProvider, Notice, ProviderResult, ProviderTools } from "./providers";
import { runLoaders } from "./policy-data";
import { normalizeEmail } from "./store";
import { codeKey, hashCode, hashToken, newToken, sameSecret } from "./tokens";
import type { AccountUser, MaybePromise, TokenKind, TokenRecord } from "./types";

/**
 * Cookie access for one request, as the plugin gives it.
 *
 * @example
 * ```ts
 * const cookies: CookieAccess = { get: () => undefined, set: () => undefined, remove: () => undefined };
 * ```
 */
export interface CookieAccess {
  get(name: string): string | undefined;
  set(name: string, value: string, maxAge: number): void;
  remove(name: string): void;
}

/**
 * Who the request is from, as `currentUser` and `requireUser` read it.
 *
 * @example
 * ```ts
 * const state: AuthState = { user: null, via: null, scopes: null, api: false };
 * ```
 */
export interface AuthState {
  user: AccountUser | null;
  /** `"session"` for a signed-in browser, `"token"` for a personal API token. */
  via: "session" | "token" | null;
  /** The token's scopes, or `null` for a session (which may do everything its user may). */
  scopes: readonly string[] | null;
  /** Whether the request is for a server route under `/api`, where a missing user is a 401. */
  readonly api: boolean;
}

/**
 * The outcome of a step: go somewhere (perhaps with a notice), go back to the form with messages, or wait.
 *
 * @example
 * ```ts
 * const outcome: Outcome = { kind: "retry", errors: { form: "Wrong email or password." } };
 * ```
 */
export type Outcome =
  | { readonly kind: "redirect"; readonly to: string }
  | { readonly kind: "retry"; readonly errors: FieldErrors }
  | { readonly kind: "limited"; readonly retryAfter: number };

/**
 * The one message every failed sign-in shows, whatever failed.
 *
 * @example
 * ```ts
 * expect(await response.text()).toContain(GENERIC_FAILURE); // "Wrong email or password."
 * ```
 */
export const GENERIC_FAILURE = "Wrong email or password.";

const REMEMBER_COOKIE = "whippet_remember";
/** How long the previous remember secret stays valid after a rotation, for requests already in flight. */
const ROTATION_GRACE_MS = 60_000;
/** API tokens record their last use at most once a minute. */
const TOUCH_EVERY_MS = 60_000;

const states = new WeakMap<object, AuthState>();
/** The context of the page or action being answered, for `can(...)` and `currentUser()` without `ctx`. */
const scope = new AsyncLocalStorage<object>();

/**
 * The context of the page or live action being answered, or `undefined` outside one.
 *
 * @example
 * ```ts
 * const ctx = scopedContext();
 * ```
 */
export function scopedContext(): object | undefined {
  return scope.getStore();
}
const requests = new WeakMap<Request, { ctx: ResolvedContext; cookies: CookieAccess; address: string }>();

/**
 * The accounts state of a context; a context the plugin did not attach has no user.
 *
 * @example
 * ```ts
 * authState(ctx).user?.email;
 * ```
 */
export function authState(ctx: object): AuthState {
  return states.get(ctx) ?? { user: null, via: null, scopes: null, api: false };
}

/**
 * The context and cookies the plugin attached to a request; used by the OAuth bridge, whose callback has the
 * request only.
 *
 * @example
 * ```ts
 * const attached = attachedTo(request)?.ctx;
 * ```
 */
export function attachedTo(
  request: Request,
): { readonly ctx: ResolvedContext; readonly cookies: CookieAccess; readonly address: string } | undefined {
  return requests.get(request);
}

/**
 * Fixed-window counters like `rateLimit` (decision 0104): in the app's storage when it is shared, so every process
 * counts together, else in this process (decision 0705).
 */
function counters(windowSeconds: number) {
  const hit = windowCounter("accounts", windowSeconds * 1000);
  return async (key: string, max: number): Promise<number> => {
    const { count, resetAt } = await hit(key);
    return count > max ? Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)) : 0;
  };
}

/**
 * Options of {@link createAccounts}, from the plugin.
 *
 * @example
 * ```ts
 * const env: AccountsEnvironment = { secret, production: false, siteUrl: null, log: console.error };
 * ```
 */
export interface AccountsEnvironment {
  readonly secret: string;
  readonly production: boolean;
  /** `site.url`: links in emails use it, never the request's `Host` header, in production. */
  readonly siteUrl: string | null;
  readonly log: (error: unknown, id: string) => void;
}

/**
 * Creates the accounts runtime for one app.
 *
 * @example
 * ```ts
 * const accounts = createAccounts(resolveAccounts(true, { production: false }), env);
 * ```
 */
export function createAccounts(config: AccountsConfig, env: AccountsEnvironment) {
  const store = config.store;
  const count = counters(config.rateLimit.window);
  const key = codeKey(env.secret);
  const rememberName = env.production ? `__Host-${REMEMBER_COOKIE}` : REMEMBER_COOKIE;
  const pending = new Set<Promise<void>>();

  const later = (send: () => MaybePromise<void>): void => {
    const task = (async () => {
      // After the response is on its way, so the time it takes does not reveal anything.
      await Promise.resolve();
      try {
        await send();
      } catch (error) {
        env.log(error, crypto.randomUUID());
      }
    })();
    pending.add(task);
    void task.finally(() => pending.delete(task));
  };

  const origin = (request: Request): string => env.siteUrl ?? new URL(request.url).origin;
  const routePath = (
    route: "magicLink" | "code" | "verifyEmail" | "resetPassword",
    query: Readonly<Record<string, string>>,
  ): string => {
    const path = config.routes[route] ?? "/";
    const search = new URLSearchParams(query).toString();
    return search === "" ? path : `${path}?${search}`;
  };

  const emailOf = (user: AccountUser) => user.email;
  // The built-in emails are imported when first sent, so apps without accounts never load them.
  const defaults: AccountsHandlers = {
    findUser: ({ email }) => store.findUserByEmail(normalizeEmail(email)),
    createUser: (input) => store.createUser({ ...input, email: normalizeEmail(input.email) }),
    verifyPassword: ({ user, password }) => builtInVerify(password, user?.passwordHash ?? null),
    hashPassword: ({ password }) => builtInHash(password),
    signIn: async ({ email, password }, event) => {
      const user = await event.defaults.findUser({ email }, event);
      return (await event.defaults.verifyPassword({ user, password }, event)) ? user : null;
    },
    sendResetEmail: async ({ user, link }) => {
      await sendEmail(
        config.emails.reset ?? (await import("./emails/ResetPassword.whip")).default,
        { name: user.name, link },
        { to: emailOf(user) },
      );
    },
    sendVerificationEmail: async ({ user, email, link }) => {
      await sendEmail(
        config.emails.verify ?? (await import("./emails/VerifyEmail.whip")).default,
        { name: user.name, link },
        { to: email },
      );
    },
    sendMagicLink: async ({ user, link }) => {
      await sendEmail(
        config.emails.magicLink ?? (await import("./emails/MagicLink.whip")).default,
        { name: user.name, link },
        { to: emailOf(user) },
      );
    },
    sendSignInCode: async ({ user, code }) => {
      await sendEmail(
        config.emails.code ?? (await import("./emails/SignInCode.whip")).default,
        { name: user.name, code },
        { to: emailOf(user) },
      );
    },
  };

  /**
   * The handlers for one request: the configured ones, with the defaults behind them. `checked` records whether
   * a password check ran, so a failure that skipped it can be made to take as long.
   */
  const handlersFor = (event: AccountsEvent) => {
    const tracker = { checked: false };
    const configured = config.handlers;
    const run: AccountsHandlers = {
      ...defaults,
      ...configured,
      verifyPassword: async (input, handlerEvent) => {
        tracker.checked = true;
        return (configured.verifyPassword ?? defaults.verifyPassword)(input, handlerEvent);
      },
    };
    const trackedDefaults: AccountsHandlers = {
      ...defaults,
      verifyPassword: async (input, handlerEvent) => {
        tracker.checked = true;
        return defaults.verifyPassword(input, handlerEvent);
      },
    };
    const handlerEvent: HandlerEvent = { ...event, defaults: trackedDefaults };
    return { run, handlerEvent, tracker };
  };

  const issueToken = async (
    kind: TokenKind,
    user: AccountUser,
    seconds: number | null,
    extra: Partial<Pick<TokenRecord, "name" | "scopes" | "data">> = {},
    prefix = "",
  ): Promise<string> => {
    const secret = newToken(prefix);
    await store.saveToken({
      kind,
      hash: await hashToken(secret),
      userId: user.id,
      expiresAt: seconds === null ? null : Date.now() + seconds * 1000,
      createdAt: Date.now(),
      lastUsedAt: null,
      name: extra.name ?? null,
      scopes: extra.scopes ?? [],
      data: extra.data ?? {},
    });
    return secret;
  };

  /** Looks a token up by its hash, checks expiry and hash in constant time, and deletes it unless `keep`. */
  const findByHash = async (kind: TokenKind, hash: string, keep: boolean): Promise<TokenRecord | null> => {
    const record = await store.findToken(kind, hash);
    if (record === null || !sameSecret(record.hash, hash) || record.kind !== kind) return null;
    if (record.expiresAt !== null && record.expiresAt <= Date.now()) {
      await store.deleteToken(kind, hash);
      return null;
    }
    if (!keep) await store.deleteToken(kind, hash);
    return record;
  };
  const consumeToken = async (kind: TokenKind, secret: string): Promise<TokenRecord | null> =>
    secret.length > 200 ? null : findByHash(kind, await hashToken(secret), false);

  const setRemember = async (cookies: CookieAccess, user: AccountUser): Promise<void> => {
    if (config.rememberFor === null) return;
    const series = newToken();
    const secret = newToken();
    await store.saveToken({
      kind: "remember",
      hash: await hashToken(series),
      userId: user.id,
      expiresAt: Date.now() + config.rememberFor * 1000,
      createdAt: Date.now(),
      lastUsedAt: Date.now(),
      name: null,
      scopes: [],
      data: { secret: await hashToken(secret), previous: "", rotatedAt: 0 },
    });
    cookies.set(rememberName, `${series}.${secret}`, config.rememberFor);
  };

  const forgetRemember = async (cookies: CookieAccess): Promise<void> => {
    const value = cookies.get(rememberName);
    if (value !== undefined) {
      const [series = ""] = value.split(".");
      if (series !== "") await store.deleteToken("remember", await hashToken(series));
      cookies.remove(rememberName);
    }
  };

  /** Signs `user` in on this request: always under a new session id (fixation protection). */
  const establish = async (ctx: ResolvedContext, user: AccountUser): Promise<void> => {
    // `Session` is the app's own type; accounts always owns `userId`, `authVersion` and `userCreatedAt` in it
    // (decisions 0563 and 0818). The creation time tells a later account under a reused id from this one.
    const data = {
      ...config.session(user),
      userId: user.id,
      authVersion: user.authVersion,
      userCreatedAt: user.createdAt,
    } as unknown as Session;
    await ctx.session.set(data);
    const state = states.get(ctx);
    if (state !== undefined) {
      state.user = user;
      state.via = "session";
      state.scopes = null;
    }
    // Signed in during this request: what the policies load is this user's now (decision 0895).
    const loading = runLoaders(ctx, user);
    if (loading !== undefined) await loading;
  };

  /** Ends every session and remembered device of `user`: their `authVersion` goes up. */
  const revokeAll = async (user: AccountUser): Promise<AccountUser> => {
    await store.deleteTokens(user.id, "remember");
    return (await store.updateUser(user.id, { authVersion: user.authVersion + 1 })) ?? user;
  };

  const resumeRemembered = async (ctx: ResolvedContext, cookies: CookieAccess, value: string): Promise<void> => {
    const [series = "", secret = ""] = value.split(".");
    const record =
      series === "" || value.length > 200 ? null : await findByHash("remember", await hashToken(series), true);
    if (record === null) {
      cookies.remove(rememberName);
      return;
    }
    const sent = await hashToken(secret);
    const current = String(record.data.secret ?? "");
    const previous = String(record.data.previous ?? "");
    const rotatedAt = Number(record.data.rotatedAt ?? 0);
    const graced = previous !== "" && Date.now() - rotatedAt < ROTATION_GRACE_MS && sameSecret(previous, sent);
    if (!sameSecret(current, sent) && !graced) {
      // A used secret came back after rotation: the cookie was copied. End every session of the account.
      const user = await store.findUserById(record.userId);
      if (user !== null) await revokeAll(user);
      cookies.remove(rememberName);
      return;
    }
    const user = await store.findUserById(record.userId);
    if (user === null) {
      cookies.remove(rememberName);
      return;
    }
    if (!graced) {
      const fresh = newToken();
      await store.updateToken("remember", record.hash, {
        lastUsedAt: Date.now(),
        data: { secret: await hashToken(fresh), previous: current, rotatedAt: Date.now() },
      });
      const left = Math.max(1, Math.floor(((record.expiresAt ?? Date.now()) - Date.now()) / 1000));
      cookies.set(rememberName, `${series}.${fresh}`, left);
    }
    await establish(ctx, user);
  };

  const resumeToken = async (state: AuthState, header: string): Promise<void> => {
    const match = /^Bearer\s+(whp_[\w-]{43})$/.exec(header);
    if (match?.[1] === undefined || config.apiTokens === null) return;
    const record = await findByHash("api", await hashToken(match[1]), true);
    const user = record === null ? null : await store.findUserById(record.userId);
    if (record === null || user === null) return;
    if (record.lastUsedAt === null || Date.now() - record.lastUsedAt > TOUCH_EVERY_MS) {
      await store.updateToken("api", record.hash, { lastUsedAt: Date.now() });
    }
    state.user = user;
    state.via = "token";
    state.scopes = record.scopes;
  };

  /** Hooks may only redirect to local paths; anything else falls back to `fallback`. */
  const after = async (
    run: (() => MaybePromise<Parameters<typeof afterRedirect>[0]>) | undefined,
    fallback: string,
  ): Promise<string> => (run === undefined ? fallback : (afterRedirect(await run()) ?? fallback));

  const limited = async (address: string, email: string | null, action: string): Promise<number> => {
    const max = config.rateLimit.max;
    // Per client (an IPv6 address by its /64) with room for a shared network, and per account.
    const byClient = await count(`${action}:ip:${addressKey(address)}`, max * 5);
    const byAccount = email === null ? 0 : await count(`${action}:email:${normalizeEmail(email)}`, max);
    return Math.max(byClient, byAccount);
  };

  const withNotice = (path: string, notice: Notice): string =>
    `${path}${path.includes("?") ? "&" : "?"}notice=${notice}`;

  /** Signs in a user that a password, a provider or OAuth vouched for: hooks, verification and the session. */
  const complete = async (
    event: AccountsEvent,
    user: AccountUser,
    method: SignInMethod,
    remember: boolean,
  ): Promise<Outcome> => {
    // Whatever a handler or provider returned, the session is bound to the stored user and its version.
    const stored = await store.findUserById(user.id);
    if (stored === null) return { kind: "retry", errors: { form: GENERIC_FAILURE } };
    if (config.verifyEmail === "required" && stored.emailVerifiedAt === null && method === "password") {
      await sendVerification(event, stored, stored.email);
      return { kind: "retry", errors: { form: "Confirm your email address first. We sent you a new link." } };
    }
    // A provider that proved control of the address (a link or a code sent to it) confirms it too.
    const verified =
      stored.emailVerifiedAt === null && (method === "magic-link" || method === "email-code")
        ? ((await store.updateUser(stored.id, { emailVerifiedAt: Date.now() })) ?? stored)
        : stored;
    await establish(event.ctx, verified);
    const cookies = requests.get(event.request)?.cookies;
    if (remember && cookies !== undefined) await setRemember(cookies, verified);
    const hook = config.hooks.afterSignIn;
    const to = await after(hook && (() => hook({ user: verified, method }, event)), config.redirects.afterSignIn);
    return { kind: "redirect", to };
  };

  const sendVerification = async (event: AccountsEvent, user: AccountUser, email: string): Promise<void> => {
    if (config.verifyEmail === false && email === user.email) return;
    const kind: TokenKind = email === user.email ? "verify" : "email-change";
    await store.deleteTokens(user.id, kind);
    const secret = await issueToken(kind, user, config.tokens.verify, { data: { email } });
    const link = `${origin(event.request)}${routePath("verifyEmail", { token: secret })}`;
    const { run, handlerEvent } = handlersFor(event);
    later(() => run.sendVerificationEmail({ user, email, link }, handlerEvent));
  };

  const failedSignIn = async (event: AccountsEvent, email: string, method: SignInMethod): Promise<Outcome> => {
    try {
      await config.hooks.onFailedSignIn?.({ email, method }, event);
    } catch (error) {
      env.log(error, crypto.randomUUID());
    }
    return { kind: "retry", errors: { form: GENERIC_FAILURE } };
  };

  const toolsFor = (event: AccountsEvent): ProviderTools => {
    const { run, handlerEvent } = handlersFor(event);
    const bound = Object.fromEntries(
      Object.entries(run).map(([name, fn]) => [
        name,
        // Each handler takes its input and the event; tools bind the event.
        (input: unknown) => (fn as (input: unknown, event: HandlerEvent) => unknown)(input, handlerEvent),
      ]),
    ) as unknown as ProviderTools["handlers"]; // built from `run`, which has exactly these keys
    return {
      handlers: bound,
      issueToken: (kind, user, seconds, data) => issueToken(kind, user, seconds, data === undefined ? {} : { data }),
      consumeToken,
      findUserById: async (id) => store.findUserById(id),
      link: (route, query) => `${origin(event.request)}${routePath(route, query)}`,
      path: routePath,
      lifetimes: { magicLink: config.tokens.magicLink, code: config.tokens.code },
      failed: async (failKey, max) => (await count(`fail:${failKey}`, max - 1)) > 0,
      storeCode: async (user, code, seconds) => {
        await store.deleteTokens(user.id, "code");
        await store.saveToken({
          kind: "code",
          hash: await hashCode(await key, user.email, code),
          userId: user.id,
          expiresAt: Date.now() + seconds * 1000,
          createdAt: Date.now(),
          lastUsedAt: null,
          name: null,
          scopes: [],
          data: {},
        });
      },
      consumeCode: async (email, code) =>
        findByHash("code", await hashCode(await key, normalizeEmail(email), code), false),
      dropTokens: async (user, kind) => {
        await store.deleteTokens(user.id, kind);
      },
      later,
    };
  };

  /** Works out who the request is from: its session, a remembered device, or an API token under `/api`. */
  const identify = async (
    ctx: ResolvedContext,
    request: Request,
    cookies: CookieAccess,
    address: string,
  ): Promise<void> => {
    requests.set(request, { ctx, cookies, address });
    const state: AuthState = { user: null, via: null, scopes: null, api: isApiPath(new URL(request.url).pathname) };
    states.set(ctx, state);
    const data = ctx.session.data;
    if (data !== null) {
      const id: unknown = Reflect.get(data, "userId");
      const version: unknown = Reflect.get(data, "authVersion");
      if (typeof version !== "number" || typeof id !== "string") return; // a session the app wrote itself
      const user = await store.findUserById(id);
      // A custom store that reuses the id of a deleted account would otherwise hand its leftover sessions to
      // the next account with that id: that account was created later (decision 0818).
      if (user?.authVersion === version && Reflect.get(data, "userCreatedAt") === user.createdAt) {
        state.user = user;
        state.via = "session";
        return;
      }
      // Signed out everywhere, password changed, deleted, or another account under the same id: it ends now.
      await ctx.session.clear();
    }
    const remembered = config.rememberFor === null ? undefined : cookies.get(rememberName);
    if (remembered !== undefined && remembered !== "") {
      await resumeRemembered(ctx, cookies, remembered);
      if (state.user !== null) return;
    }
    const header = request.headers.get("authorization");
    if (state.api && header !== null) await resumeToken(state, header);
  };

  return {
    config,
    rememberName,
    defaults,

    /** Runs `fn` with `ctx` as the current context, for checks in templates. */
    inScope: <T>(ctx: object, fn: () => Promise<T>): Promise<T> => scope.run(ctx, fn),

    /** Waits for emails and other work started after responses; for tests. */
    async settled(): Promise<void> {
      while (pending.size > 0) await Promise.all([...pending]);
    },

    /** Works out who the request is from, then what the policies load; the plugin calls it once per request. */
    async attach(ctx: ResolvedContext, request: Request, cookies: CookieAccess, address: string): Promise<void> {
      await identify(ctx, request, cookies, address);
      const user = authState(ctx).user;
      // Without a policy that loads nothing is awaited, so sync policies cost a request nothing (decision 0895).
      const loading = user === null ? undefined : runLoaders(ctx, user);
      if (loading !== undefined) await loading;
    },

    /** Counts an attempt; the number of seconds to wait when over the limit, else 0. */
    limited,

    async signUp(event: AccountsEvent, given: SignUpInput): Promise<Outcome> {
      const outcome = beforeOutcome(await config.hooks.beforeSignUp?.(given, event), given);
      if (outcome.errors !== null) return { kind: "retry", errors: outcome.errors };
      const input = outcome.input;
      const { run, handlerEvent } = handlersFor(event);
      const passwordHash = await run.hashPassword({ password: input.password }, handlerEvent);
      const user = await run.createUser(
        { email: normalizeEmail(input.email), name: input.name.trim(), passwordHash },
        handlerEvent,
      );
      if (user === null) {
        return { kind: "retry", errors: { email: "This address cannot be used. Sign in, or reset your password." } };
      }
      if (config.verifyEmail !== false) await sendVerification(event, user, user.email);
      const hook = config.hooks.afterSignUp;
      if (config.verifyEmail === "required") {
        const signInPath = config.routes.signIn ?? "/";
        return {
          kind: "redirect",
          to: await after(hook && (() => hook({ user }, event)), withNotice(signInPath, "check-email")),
        };
      }
      await establish(event.ctx, user);
      return { kind: "redirect", to: await after(hook && (() => hook({ user }, event)), config.redirects.afterSignUp) };
    },

    async signIn(event: AccountsEvent, given: SignInInput): Promise<Outcome> {
      const outcome = beforeOutcome(await config.hooks.beforeSignIn?.(given, event), given);
      if (outcome.errors !== null) return { kind: "retry", errors: outcome.errors };
      const input = outcome.input;
      const { run, handlerEvent, tracker } = handlersFor(event);
      let user: AccountUser | null;
      try {
        user = await run.signIn({ email: input.email, password: input.password }, handlerEvent);
      } catch (error) {
        // A failing handler is a failed sign-in for the visitor; the details go to the log only.
        env.log(error, crypto.randomUUID());
        user = null;
      }
      if (!tracker.checked) {
        // The handler answered without a password check (an unknown user, say): pay for one anyway, so the
        // response time does not tell which accounts exist.
        await builtInVerify(input.password, null);
      }
      if (user === null) return failedSignIn(event, input.email, "password");
      return complete(event, user, "password", input.remember && config.rememberFor !== null);
    },

    async signInWithProvider(
      event: AccountsEvent,
      provider: AuthProvider,
      form: Record<string, string>,
    ): Promise<Outcome> {
      let result: ProviderResult;
      try {
        result = await provider.signIn({ ...event, form }, toolsFor(event));
      } catch (error) {
        env.log(error, crypto.randomUUID());
        result = null;
      }
      if (result === null) return failedSignIn(event, form.email ?? "", provider.id);
      if ("errors" in result) return { kind: "retry", errors: result.errors };
      if ("notice" in result) {
        const to =
          result.redirect !== undefined && result.redirect.startsWith("/") && !result.redirect.startsWith("//")
            ? result.redirect
            : (config.routes.signIn ?? "/");
        return { kind: "redirect", to: withNotice(to, result.notice) };
      }
      return complete(event, result.user, provider.id, form.remember === "on");
    },

    /** Signs in a user found by OAuth or another outside system: the same session handling and hooks. */
    signInUser: (event: AccountsEvent, user: AccountUser, method: SignInMethod) => complete(event, user, method, false),

    async signOut(event: AccountsEvent, everywhere: boolean): Promise<Outcome> {
      const user = authState(event.ctx).user;
      const cookies = requests.get(event.request)?.cookies;
      if (cookies !== undefined) await forgetRemember(cookies);
      if (everywhere && user !== null) await revokeAll(user);
      await event.ctx.session.clear();
      const state = states.get(event.ctx);
      if (state !== undefined) state.user = null;
      const hook = config.hooks.afterSignOut;
      const fallback = everywhere
        ? withNotice(config.routes.signIn ?? "/", "signed-out-everywhere")
        : config.redirects.afterSignOut;
      return { kind: "redirect", to: await after(hook && (() => hook({ user, everywhere }, event)), fallback) };
    },

    async forgotPassword(event: AccountsEvent, given: { readonly email: string }): Promise<Outcome> {
      const outcome = beforeOutcome(await config.hooks.beforePasswordReset?.(given, event), given);
      if (outcome.errors !== null) return { kind: "retry", errors: outcome.errors };
      const email = outcome.input.email;
      const { run, handlerEvent } = handlersFor(event);
      const base = origin(event.request);
      // Found and sent after the response: the answer is the same, as fast, whether the account exists.
      later(async () => {
        const user = await run.findUser({ email }, handlerEvent);
        if (user === null) return;
        await store.deleteTokens(user.id, "reset");
        const secret = await issueToken("reset", user, config.tokens.reset);
        await run.sendResetEmail(
          { user, link: `${base}${routePath("resetPassword", { token: secret })}` },
          handlerEvent,
        );
      });
      return { kind: "redirect", to: withNotice(config.routes.forgotPassword ?? "/", "reset-sent") };
    },

    /** Whether a reset link still works, without using it up; the reset page asks before showing the form. */
    async resetTokenValid(secret: string): Promise<boolean> {
      return secret.length <= 200 && (await findByHash("reset", await hashToken(secret), true)) !== null;
    },

    async resetPassword(event: AccountsEvent, secret: string, password: string): Promise<Outcome> {
      const record = await consumeToken("reset", secret);
      const user = record === null ? null : await store.findUserById(record.userId);
      if (user === null) {
        return { kind: "redirect", to: withNotice(config.routes.forgotPassword ?? "/", "link-expired") };
      }
      const { run, handlerEvent } = handlersFor(event);
      const passwordHash = await run.hashPassword({ password }, handlerEvent);
      await store.deleteTokens(user.id, "reset");
      const revoked = await revokeAll(user);
      const updated =
        (await store.updateUser(user.id, {
          passwordHash,
          // The link reached the address, so it is confirmed.
          emailVerifiedAt: revoked.emailVerifiedAt ?? Date.now(),
        })) ?? revoked;
      await establish(event.ctx, updated);
      const hook = config.hooks.afterPasswordReset;
      return {
        kind: "redirect",
        to: await after(hook && (() => hook({ user: updated }, event)), config.redirects.afterSignIn),
      };
    },

    async verifyEmail(event: AccountsEvent, secret: string): Promise<Outcome> {
      const record = (await consumeToken("verify", secret)) ?? (await consumeToken("email-change", secret));
      const user = record === null ? null : await store.findUserById(record.userId);
      const email = record === null ? "" : String(record.data.email ?? "");
      const signInPath = config.routes.signIn ?? "/";
      if (record === null || user === null || email === "") {
        return { kind: "redirect", to: withNotice(signInPath, "link-expired") };
      }
      const changed = record.kind === "email-change";
      if (!changed && user.email !== email) return { kind: "redirect", to: withNotice(signInPath, "link-expired") };
      const updated = await store.updateUser(user.id, { email, emailVerifiedAt: Date.now() });
      if (updated === null) return { kind: "redirect", to: withNotice(signInPath, "link-expired") };
      // The session is renewed under the same user so its version stays right.
      if (authState(event.ctx).user?.id === updated.id) await establish(event.ctx, updated);
      const hook = config.hooks.afterEmailVerified;
      const fallback = withNotice(
        authState(event.ctx).user === null ? signInPath : (config.routes.settings ?? "/"),
        "email-verified",
      );
      return { kind: "redirect", to: await after(hook && (() => hook({ user: updated }, event)), fallback) };
    },

    async resendVerification(event: AccountsEvent, user: AccountUser): Promise<Outcome> {
      if (user.emailVerifiedAt === null) await sendVerification(event, user, user.email);
      return { kind: "redirect", to: withNotice(config.routes.settings ?? "/", "verification-sent") };
    },

    /** Checks the current password of a signed-in user before a sensitive change; users without one pass. */
    async confirmPassword(event: AccountsEvent, user: AccountUser, password: string): Promise<boolean> {
      if (user.passwordHash === null) return true;
      const { run, handlerEvent } = handlersFor(event);
      return run.verifyPassword({ user, password }, handlerEvent);
    },

    async changeEmail(event: AccountsEvent, user: AccountUser, email: string): Promise<Outcome> {
      const next = normalizeEmail(email);
      if (next === user.email) return { kind: "retry", errors: { email: "This is already your address." } };
      // Nothing changes until the new address confirms; whether it is taken shows only then.
      await sendVerification(event, user, next);
      return { kind: "redirect", to: withNotice(config.routes.settings ?? "/", "email-change-sent") };
    },

    async changePassword(event: AccountsEvent, user: AccountUser, password: string): Promise<Outcome> {
      const { run, handlerEvent } = handlersFor(event);
      const passwordHash = await run.hashPassword({ password }, handlerEvent);
      const revoked = await revokeAll(user);
      const updated = (await store.updateUser(user.id, { passwordHash })) ?? revoked;
      // Every other session ends; this one goes on under a new id.
      await establish(event.ctx, updated);
      return { kind: "redirect", to: withNotice(config.routes.settings ?? "/", "password-changed") };
    },

    async deleteAccount(event: AccountsEvent, user: AccountUser): Promise<Outcome> {
      const cookies = requests.get(event.request)?.cookies;
      if (cookies !== undefined) await forgetRemember(cookies);
      await store.deleteUser(user.id);
      await event.ctx.session.clear();
      const state = states.get(event.ctx);
      if (state !== undefined) state.user = null;
      return { kind: "redirect", to: withNotice(config.redirects.afterSignOut, "account-deleted") };
    },

    async createApiToken(
      user: AccountUser,
      input: { readonly name: string; readonly scopes: readonly string[]; readonly days: number | null },
    ): Promise<string> {
      const limit = config.apiTokens;
      if (limit === null) throw new Error("whippet: accounts.apiTokens is off.");
      const scopes = input.scopes.filter((scope) => limit.scopes.includes(scope));
      const seconds = Math.min(limit.maxAge, (input.days ?? Infinity) * 86_400);
      return issueToken("api", user, seconds, { name: input.name, scopes }, "whp_");
    },

    async listApiTokens(user: AccountUser): Promise<readonly TokenRecord[]> {
      const now = Date.now();
      return (await store.listTokens(user.id, "api")).filter(
        (token) => token.expiresAt === null || token.expiresAt > now,
      );
    },

    async revokeApiToken(user: AccountUser, hash: string): Promise<void> {
      const record = await store.findToken("api", hash);
      // Only the owner can revoke a token; another user's hash does nothing.
      if (record?.userId === user.id) await store.deleteToken("api", hash);
    },
  };
}

/**
 * The accounts runtime of an app.
 *
 * @example
 * ```ts
 * const accounts: Accounts = createAccounts(config, env);
 * ```
 */
export type Accounts = ReturnType<typeof createAccounts>;

let current: Accounts | null = null;

/**
 * Sets the app's accounts runtime; the plugin calls it at startup. Returns the previous one.
 *
 * @example
 * ```ts
 * configureAccounts(createAccounts(config, env));
 * ```
 */
export function configureAccounts(accounts: Accounts | null): Accounts | null {
  const previous = current;
  current = accounts;
  return previous;
}

/**
 * The app's accounts runtime. Throws when the config has no `accounts` option.
 *
 * @example
 * ```ts
 * await accountsRuntime().settled();
 * ```
 */
export function accountsRuntime(): Accounts {
  if (current === null) {
    throw new Error("whippet: accounts: the accounts system is off. Add `accounts: true` to whippet.config.ts.");
  }
  return current;
}
