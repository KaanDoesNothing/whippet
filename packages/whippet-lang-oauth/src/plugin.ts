/**
 * The Elysia plugin (decision 0240): `GET <prefix>/:provider` starts a sign-in and `GET <prefix>/:provider/callback`
 * finishes it, then hands the verified profile to `onSignIn` together with the request's Whippet session.
 */
import { Elysia, type Context as ElysiaContext } from "elysia";
import { isRedirect, type SessionHandle } from "whippet-lang";
import { OAuthError, secureUrl } from "./http";
import {
  checkSecret,
  openPending,
  pkceChallenge,
  randomToken,
  sealPending,
  stateKeys,
  type PendingSignIn,
} from "./state";
import type { OAuthProfile, OAuthProvider, OAuthTokens } from "./types";

/** A sign-in must finish within this time; providers' codes last about as long (GitHub: 10 minutes). */
const PENDING_SECONDS = 600;
/** A local path: one `/` and not `//` or `/\`, which browsers read as another host. No spaces or controls. */
// eslint-disable-next-line no-control-regex -- refusing control characters is the point of this pattern.
const LOCAL_PATH = /^\/(?![/\\])[^\s\\\u0000-\u001f\u007f]{0,2047}$/;

/**
 * What `onSignIn` receives once the provider has vouched for the user.
 *
 * @example
 * ```ts
 * const onSignIn = async ({ provider, profile, session }: SignInEvent) => {
 *   const user = await findOrCreateUser(provider, profile.id, profile);
 *   await session.set({ userId: user.id });
 * };
 * ```
 */
export interface SignInEvent {
  /** The provider's id, such as `"github"`. */
  readonly provider: string;
  readonly profile: OAuthProfile;
  readonly tokens: OAuthTokens;
  /** The request's Whippet session. `session.set()` signs in under a new session id. */
  readonly session: SessionHandle;
  /** Where the visitor asked to go afterwards (`?returnTo=` on the start URL, a local path), or `redirectTo`. */
  readonly returnTo: string;
  readonly request: Request;
}

/**
 * A failed sign-in, as passed to `onError`. `reason` is a fixed code such as `state_mismatch`; it never holds a
 * token, a code or a response body. `id` is the reference shown to the visitor.
 *
 * @example
 * ```ts
 * const failure: SignInFailure = { id: "dGhyZWU", provider: "github", reason: "state_mismatch", cause: undefined };
 * ```
 */
export interface SignInFailure {
  readonly id: string;
  readonly provider: string;
  readonly reason: string;
  /** The underlying error, for failures inside `onSignIn` or the network. */
  readonly cause: unknown;
}

/**
 * Options of {@link oauth}.
 *
 * @example
 * ```ts
 * const options: OAuthOptions = {
 *   secret: Bun.env.WHIPPET_SECRET!,
 *   redirectBase: "https://example.com",
 *   providers: [github({ clientId, clientSecret })],
 *   onSignIn: async ({ profile, session }) => session.set({ userId: await userFor(profile) }),
 * };
 * ```
 */
export interface OAuthOptions {
  readonly providers: readonly OAuthProvider[];
  /** The app's `secret` (the same as `whippet({ secret })`), one key or a list, newest first. */
  readonly secret: string | readonly string[];
  /**
   * The public origin of the app, such as `https://example.com`. Redirect URIs are built from it, never from the
   * request's `Host`, and must be registered at the provider exactly: `<redirectBase><prefix>/<id>/callback`.
   * With `https:` the sign-in cookie is `Secure` and `__Host-` prefixed.
   */
  readonly redirectBase: string;
  /**
   * Called after a successful sign-in. Call `session.set()` here to sign the visitor in. Return a local path to
   * go there, or nothing to go to `returnTo`. Throwing `redirect()` from `whippet-lang` also works; any other
   * error shows the generic failure page.
   */
  // `void` so that `async ({ session }) => { await session.set(...) }`, which returns nothing, type-checks.
  // eslint-disable-next-line @typescript-eslint/no-invalid-void-type
  readonly onSignIn: (event: SignInEvent) => string | void | Promise<string | void>;
  /** Where the routes live. Defaults to `/auth`. */
  readonly prefix?: string;
  /** Where to go after sign-in when nothing else says. Defaults to `/`. */
  readonly redirectTo?: string;
  /**
   * A page to send visitors to when sign-in fails, as `<errorPath>?error=<id>`. Without it they see a small
   * generic page with the id.
   */
  readonly errorPath?: string;
  /** Receives every failure with its id. Defaults to one `console.error` line with the id, provider and reason. */
  readonly onError?: (failure: SignInFailure) => void;
}

function checkPath(value: string, what: string): string {
  if (!LOCAL_PATH.test(value))
    throw new Error(`oauth({ ${what} }): ${JSON.stringify(value)} must be a local path such as "/".`);
  return value;
}

function checkOptions(options: OAuthOptions) {
  const base = secureUrl(options.redirectBase, "oauth({ redirectBase })");
  if (base.pathname !== "/" || base.search) {
    throw new Error(
      `oauth({ redirectBase }): ${JSON.stringify(options.redirectBase)} must be an origin, such as "https://example.com".`,
    );
  }
  const prefix = checkPath(options.prefix ?? "/auth", "prefix").replace(/\/$/, "");
  if (prefix === "") throw new Error(`oauth({ prefix }): use a path such as "/auth".`);
  const providers = new Map<string, OAuthProvider>();
  for (const provider of options.providers) {
    if (providers.has(provider.id))
      throw new Error(`oauth({ providers }): two providers have the id "${provider.id}".`);
    providers.set(provider.id, provider);
  }
  if (providers.size === 0) throw new Error("oauth({ providers }): give at least one provider.");
  if (options.errorPath !== undefined) checkPath(options.errorPath, "errorPath");
  return {
    origin: base.origin,
    prefix,
    providers,
    secure: base.protocol === "https:",
    redirectTo: checkPath(options.redirectTo ?? "/", "redirectTo"),
  };
}

/** The response headers of both routes: nothing here may be cached, and the callback URL holds a code. */
const NO_STORE = { "cache-control": "no-store", "referrer-policy": "no-referrer" } as const;

function failurePage(id: string): string {
  // `id` is base64url from randomToken, so it needs no escaping.
  return (
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Sign-in failed</title>` +
    `<meta name="viewport" content="width=device-width, initial-scale=1"></head><body>` +
    `<h1>Sign-in did not complete</h1><p>Please go back and try again.</p>` +
    `<p>Reference: <code>${id}</code></p></body></html>`
  );
}

/** Reads the Whippet session from the route context; the `whippet()` plugin adds it with a global `resolve`. */
function sessionOf(context: object): SessionHandle {
  const session = "session" in context ? context.session : undefined;
  if (typeof session !== "object" || session === null || !("set" in session) || typeof session.set !== "function") {
    const message = "oauth(): no session in this app. Use it after whippet({ session: {} }), as app.use(oauth(...)).";
    throw new OAuthError("no_session", { cause: new Error(message) });
  }
  // Checked above to be the object the whippet() plugin resolves, with its `set` method.
  return session as SessionHandle;
}

/** Adds `error=<id>` to a local path that may already have a query. */
function withError(path: string, id: string): string {
  const url = new URL(path, "http://localhost");
  url.searchParams.set("error", id);
  return url.pathname + url.search;
}

/** The sign-in cookie of one request, through Elysia's jar with fixed flags. */
function pendingCookie(cookie: ElysiaContext["cookie"], name: string, secure: boolean) {
  // Lax, not Strict: the callback is a top-level GET navigation from the provider's site, which Lax allows.
  const flags = { httpOnly: true, sameSite: "lax", path: "/", secure } as const;
  // Elysia's jar is a Proxy that returns a Cookie for every name, so this is never undefined at runtime.
  const jar = cookie[name];
  return {
    read: () => (typeof jar?.value === "string" ? jar.value : undefined),
    write: (value: string) => jar?.set({ ...flags, value, maxAge: PENDING_SECONDS }),
    remove: () => jar?.set({ ...flags, value: "", maxAge: 0, expires: new Date(0) }),
  };
}

/**
 * Creates the sign-in routes for Elysia: `GET /auth/<provider>` sends the browser to the provider, with PKCE
 * (S256), a random `state` and, for OpenID Connect, a `nonce`; `GET /auth/<provider>/callback` checks them all,
 * exchanges the code, verifies the ID token, loads the profile and calls `onSignIn`. `state`, the PKCE verifier
 * and the nonce travel in a short-lived encrypted cookie, bound to the browser and used once. Use it after the
 * `whippet()` plugin with sessions on; `onSignIn` receives the session. A failure shows a generic page (or goes
 * to `errorPath`) with a reference id, and `onError` gets the reason.
 *
 * @example
 * ```ts
 * import { github, google, oauth } from "whippet-lang-oauth";
 *
 * new Elysia()
 *   .use(whippet({ secret, session: {} }))
 *   .use(
 *     oauth({
 *       secret,
 *       redirectBase: "https://example.com",
 *       providers: [github({ clientId, clientSecret }), google({ clientId: gId, clientSecret: gSecret })],
 *       onSignIn: async ({ provider, profile, session }) => {
 *         const user = await findOrCreateUser(provider, profile.id, profile.name);
 *         await session.set({ userId: user.id });
 *       },
 *     }),
 *   );
 * ```
 */
export function oauth(options: OAuthOptions) {
  const config = checkOptions(options);
  const keys = stateKeys(checkSecret(options.secret));
  const cookieName = config.secure ? "__Host-whippet_oauth" : "whippet_oauth";
  const redirectUri = (id: string) => `${config.origin}${config.prefix}/${id}/callback`;
  const report =
    options.onError ??
    ((failure: SignInFailure) => {
      console.error(
        `whippet-lang-oauth: sign-in failed (ref ${failure.id}, provider ${failure.provider}): ${failure.reason}`,
      );
    });

  const fail = (provider: string, reason: string, cause: unknown): Response => {
    const id = randomToken(6);
    report({ id, provider, reason, cause });
    if (options.errorPath !== undefined) {
      return new Response(null, {
        status: 303,
        headers: { ...NO_STORE, location: withError(options.errorPath, id) },
      });
    }
    return new Response(failurePage(id), {
      status: 400,
      headers: { ...NO_STORE, "content-type": "text/html; charset=utf-8" },
    });
  };
  const failWith = (provider: string, error: unknown): Response =>
    error instanceof OAuthError
      ? fail(provider, error.reason, error.cause)
      : fail(provider, "on_sign_in_failed", error);

  return new Elysia({ name: "whippet-lang-oauth", seed: config.prefix })
    .get(`${config.prefix}/:provider`, async ({ params, query, cookie, set, redirect }) => {
      const provider = config.providers.get(params.provider);
      if (!provider) return new Response("Not found", { status: 404 });
      Object.assign(set.headers, NO_STORE);
      const requested = typeof query.returnTo === "string" && LOCAL_PATH.test(query.returnTo) ? query.returnTo : null;
      const pending: PendingSignIn = {
        provider: provider.id,
        state: randomToken(32),
        verifier: randomToken(32),
        nonce: randomToken(32),
        returnTo: requested ?? config.redirectTo,
        expiresAt: Date.now() + PENDING_SECONDS * 1000,
      };
      let url: URL;
      try {
        url = await provider.authorizationUrl({
          redirectUri: redirectUri(provider.id),
          state: pending.state,
          challenge: await pkceChallenge(pending.verifier),
          nonce: pending.nonce,
        });
      } catch (error) {
        return failWith(provider.id, error);
      }
      pendingCookie(cookie, cookieName, config.secure).write(await sealPending(await keys, pending));
      return redirect(url.href, 302);
    })
    .get(`${config.prefix}/:provider/callback`, async (context) => {
      const { params, query, cookie, set, request, redirect } = context;
      const provider = config.providers.get(params.provider);
      if (!provider) return new Response("Not found", { status: 404 });
      Object.assign(set.headers, NO_STORE);
      const jar = pendingCookie(cookie, cookieName, config.secure);
      const raw = jar.read();
      // Single use: the cookie goes whatever happens next, so a replayed callback finds nothing.
      if (raw !== undefined) jar.remove();

      let event: SignInEvent;
      try {
        const pending = raw === undefined ? null : await openPending(await keys, raw, Date.now());
        if (!pending) throw new OAuthError("state_missing");
        if (pending.provider !== provider.id) throw new OAuthError("provider_mismatch");
        const state = typeof query.state === "string" ? query.state : "";
        if (!sameString(state, pending.state)) throw new OAuthError("state_mismatch");
        if (typeof query.error === "string") {
          const code = /^[\w.-]{1,64}$/.test(query.error) ? query.error : "unknown";
          throw new OAuthError(`provider_error:${code}`);
        }
        if (typeof query.code !== "string" || query.code === "") throw new OAuthError("code_missing");
        const { profile, tokens } = await provider.finish({
          code: query.code,
          verifier: pending.verifier,
          redirectUri: redirectUri(provider.id),
          nonce: pending.nonce,
          iss: typeof query.iss === "string" ? query.iss : null,
          now: Date.now(),
        });
        event = {
          provider: provider.id,
          profile,
          tokens,
          session: sessionOf(context),
          returnTo: pending.returnTo,
          request,
        };
      } catch (error) {
        return failWith(provider.id, error);
      }

      let target: unknown;
      try {
        target = await options.onSignIn(event);
      } catch (error) {
        // A redirect from whippet-lang is the app's answer, not a failure; the whippet() plugin sends it.
        if (isRedirect(error)) throw error;
        return failWith(provider.id, error);
      }
      return redirect(typeof target === "string" ? target : event.returnTo, 303);
    });
}

/** Compares in constant time for equal lengths; `state` is not secret from the visitor, but this costs nothing. */
function sameString(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.byteLength !== right.byteLength || left.byteLength === 0) return false;
  let difference = 0;
  for (let index = 0; index < left.byteLength; index += 1) difference |= (left[index] ?? 0) ^ (right[index] ?? 0);
  return difference === 0;
}
