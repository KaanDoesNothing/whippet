/**
 * Public entry of `whippet-lang`: the types an application writes against, `redirect()` and `notFound()`.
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
 * The app's runtime config (`ctx.config`, decision 0415): the `runtimeConfig` option with environment overrides.
 * Applications describe their keys by augmenting this interface and {@link PublicRuntimeConfig}.
 *
 * @example
 * ```ts
 * declare module "whippet-lang" {
 *   interface RuntimeConfig {
 *     apiSecret: string;
 *   }
 *   interface PublicRuntimeConfig {
 *     apiBase: string;
 *   }
 * }
 * ```
 */
export interface RuntimeConfig {
  /** Values the browser may see, also available there through `publicConfig()` from `whippet-lang/client`. */
  readonly public: PublicRuntimeConfig;
}

/**
 * The browser-safe part of {@link RuntimeConfig}, written into every page by `@whippetHead`. Never put secrets here.
 *
 * @example
 * ```ts
 * declare module "whippet-lang" {
 *   interface PublicRuntimeConfig {
 *     apiBase: string;
 *   }
 * }
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- empty on purpose: applications fill it through declaration merging.
export interface PublicRuntimeConfig {}

/**
 * The app's feature flags as `ctx.flags` (decision 0548): one boolean per flag of the `flags` config option.
 * Applications list their flags by augmenting this interface.
 *
 * @example
 * ```ts
 * declare module "whippet-lang" {
 *   interface Flags {
 *     newCheckout: boolean;
 *   }
 * }
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- empty on purpose: applications fill it through declaration merging.
export interface Flags {}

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
 * A call found in the content of a compound component (decision 0690), and the parts a `children:` line gives.
 * A TypeScript helper that reads a component's parts names them with these.
 *
 * @example
 * ```ts
 * import type { Part } from "whippet-lang";
 *
 * const values = (parts: readonly Part<"ToggleGroupItem", { readonly value: string }>[]) =>
 *   parts.map((part) => part.props.value);
 * ```
 */
export type { Part, PartOf, PartProps } from "./server/parts";

/**
 * The `page` prop every layout of a file route receives (decision 0161): the page's title, URL path, and a
 * Markdown page's frontmatter and headings.
 *
 * @example
 * ```ts
 * import type { PageInfo } from "whippet-lang";
 *
 * const title = (page: PageInfo) => (page.title === null ? "My site" : `${page.title} | My site`);
 * ```
 */
export type { PageInfo } from "./router/page-info";

/**
 * A value still loading, made by `defer()` in `@route` and shown with `@await` (decision 0740). A component that
 * receives one as a prop renders it with its own `@await`.
 *
 * @example
 * ```ts
 * import type { Deferred } from "whippet-lang";
 *
 * type Props = { readonly posts: Deferred<readonly Post[]> };
 * ```
 */
export type { Deferred } from "./server/defer";
export { defer, isDeferred } from "./server/defer";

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

const NOT_FOUND = Symbol.for("whippet-lang.not-found");

/**
 * Thrown when a page or a route has nothing to show. The Elysia plugin answers it with `404 Not Found`, rendering
 * the nearest `404.whip` of the pages directory when there is one. Create it with {@link notFound}; check for it
 * with {@link isNotFound}.
 *
 * @example
 * ```ts
 * try {
 *   findOrThrow(id);
 * } catch (error) {
 *   if (isNotFound(error)) console.log(error.status); // 404
 * }
 * ```
 */
export class NotFound extends Error {
  /** Always 404. */
  readonly status = 404;
  // A registry symbol rather than `instanceof`, so two copies of this module still recognise each other.
  readonly [NOT_FOUND] = true;

  constructor(message = "Not found") {
    super(message);
    this.name = "NotFound";
  }
}

/**
 * Creates a {@link NotFound} to throw from a route, a guard or a component. Inside `@route`, `notFound()` is a
 * built-in that throws by itself, so `load user = findUser(params.id) ?? notFound()` works (decision 0110).
 *
 * @example
 * ```ts
 * import { notFound } from "whippet-lang";
 *
 * app.get("/files/:name", ({ params }) => {
 *   const file = findFile(params.name);
 *   if (!file) throw notFound();
 *   return file;
 * });
 * ```
 */
export function notFound(): NotFound {
  return new NotFound();
}

/**
 * Tells whether a thrown value is a {@link NotFound}, also across duplicate copies of `whippet-lang`.
 *
 * @example
 * ```ts
 * isNotFound(notFound()); // true
 * isNotFound(new Error("boom")); // false
 * ```
 */
export function isNotFound(value: unknown): value is NotFound {
  return typeof value === "object" && value !== null && NOT_FOUND in value;
}
