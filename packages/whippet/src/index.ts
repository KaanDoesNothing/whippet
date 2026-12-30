/**
 * Public entry of `whippet-lang`: the types an application writes against, and `redirect()`.
 *
 * The Elysia plugin lives in `whippet-lang/elysia`, the Bun loader in `whippet-lang/bun`.
 */
// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- a script .d.ts cannot be imported; this brings the "*.whip" module declaration to every importer of whippet-lang.
/// <reference path="./whip-modules.d.ts" />

/**
 * Per-request data that the Elysia plugin's `context` option returns. Applications describe its fields by
 * augmenting this interface; `ctx` in `@server` blocks and `whippet` in Elysia routes then have that type.
 *
 * @example
 * ```ts
 * declare module "whippet-lang" {
 *   interface Context {
 *     user: User | null;
 *   }
 * }
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- empty on purpose: applications fill it through declaration merging.
export interface Context {}

/**
 * What the application keeps in a signed-in visitor's session. Applications describe it by augmenting this
 * interface; `session.data` is then `Session | null` and `session.set()` takes a `Session`. Keep it small and
 * JSON-serialisable: the cookie store holds it in an encrypted cookie of at most about 4 KB.
 *
 * @example
 * ```ts
 * declare module "whippet-lang" {
 *   interface Session {
 *     userId: number;
 *   }
 * }
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- empty on purpose: applications fill it through declaration merging.
export interface Session {}

/**
 * The per-request session (`ctx.session` and `session` in Elysia routes) and the context that carries it.
 *
 * @example
 * ```ts
 * import type { SessionHandle } from "whippet-lang";
 *
 * async function signIn(session: SessionHandle, userId: number) {
 *   await session.set({ userId });
 * }
 * ```
 */
export type { SessionHandle, ResolvedContext } from "./session/types";

/**
 * A compiled `.whip` component, the default export of a `.whip` module (decision 0003), and the content and
 * options its `render` takes. Defined next to the runtime that creates components.
 *
 * @example
 * ```ts
 * import Login from "./views/Login.whip";
 *
 * const html: string = await Login.render({ error: null }, { context: { user: null } });
 * ```
 */
export type { Component, Content, RenderOptions as ComponentRenderOptions } from "./server/component";

/**
 * Props type of a `.whip` import until `whippet check` (milestone 2) generates exact types per file.
 *
 * @example
 * ```ts
 * const props: UnknownProps = { error: null };
 * ```
 */
export type UnknownProps = Readonly<Record<string, unknown>>;

const REDIRECT = Symbol.for("whippet-lang.redirect");

/**
 * A redirect thrown from a guard or a route. The Elysia plugin turns it into a `303 See Other` response.
 * Create it with {@link redirect}; check for it with {@link isRedirect}.
 *
 * @example
 * ```ts
 * try {
 *   requireUser(ctx);
 * } catch (error) {
 *   if (isRedirect(error)) console.log(error.location); // "/login"
 * }
 * ```
 */
export class Redirect extends Error {
  /** Target URL, sent as the `Location` header. */
  readonly location: string;
  /** Always 303, so the browser follows with `GET` after a form `POST`. */
  readonly status = 303;
  // A registry symbol rather than `instanceof`, so two copies of this module still recognise each other.
  readonly [REDIRECT] = true;

  constructor(location: string) {
    super(`Redirect to ${location}`);
    this.name = "Redirect";
    this.location = location;
  }
}

// Absolute URLs are limited to http(s), so a redirect can never become a `javascript:` or `data:` navigation.
const SAFE_LOCATION = /^(?:\/(?![/\\])|\.{1,2}\/|[?#]|https?:\/\/)/i;
// Header values must not contain line breaks or other control characters.
// eslint-disable-next-line no-control-regex -- matching control characters is the point of this pattern.
const CONTROL = /[\u0000-\u001f\u007f]/;

/**
 * Creates a {@link Redirect} to throw from a guard or a route. Accepts a path (`/login`), a relative URL, or an
 * absolute `http`/`https` URL. Protocol-relative URLs (`//host`) and other schemes are rejected, so a
 * redirect target built from user input cannot leave for another scheme or host by accident.
 *
 * @example
 * ```ts
 * import { redirect } from "whippet-lang";
 *
 * export function requireUser(ctx: { user: User | null }): User {
 *   if (!ctx.user) throw redirect("/login");
 *   return ctx.user;
 * }
 * ```
 */
export function redirect(url: string): Redirect {
  if (CONTROL.test(url) || !SAFE_LOCATION.test(url)) {
    throw new TypeError(`redirect(${JSON.stringify(url)}): use a path such as "/login" or an absolute http(s) URL.`);
  }
  return new Redirect(url);
}

/**
 * Tells whether a thrown value is a {@link Redirect}, also across duplicate copies of `whippet-lang`.
 *
 * @example
 * ```ts
 * isRedirect(redirect("/login")); // true
 * isRedirect(new Error("boom")); // false
 * ```
 */
export function isRedirect(value: unknown): value is Redirect {
  return typeof value === "object" && value !== null && REDIRECT in value;
}
