/**
 * The Elysia plugin, published as `whippet-lang/elysia`.
 *
 * It provides `whippet` (the resolved context), `session` and `render` in every route, turns a thrown
 * `redirect()` into a 303, refuses cross-site requests that could change state, and hides error details in
 * production. The snapshot and action endpoint at `path` arrives with live components (decision 0032).
 */
import { Elysia, type Context as ElysiaContext } from "elysia";
import { isRedirect, redirect, type Component, type Context } from "./index";
import { isForbidden } from "./server/forbidden";
import { checkSecret } from "./server/keys";
import { crossSiteCheck, type CrossSiteOptions } from "./server/origin";
import { htmlResponse, renderPage } from "./server/render";
import { disabledSession, openSession, sessionConfig, type CookieIO, type SessionConfig } from "./session/handle";
import type { ResolvedContext, SessionHandle, SessionOptions } from "./session/types";

/**
 * The parts of Elysia's request context that the `context` option receives, and the request's session.
 *
 * @example
 * ```ts
 * const context = ({ session }: RequestContext) => ({ user: session.data ? findUser(session.data.userId) : null });
 * ```
 */
export type RequestContext = Pick<ElysiaContext, "request" | "cookie" | "headers" | "set" | "server" | "path"> & {
  readonly session: SessionHandle;
};

/**
 * How Whippet learns about the request: the per-request {@link Context} and who a snapshot belongs to.
 *
 * @example
 * ```ts
 * const options: ContextOptions = {
 *   context: ({ cookie }) => ({ user: currentUser(cookie.session?.value as string | undefined) }),
 *   identity: (ctx) => ctx.user?.id.toString() ?? "guest",
 * };
 * ```
 */
export interface ContextOptions {
  /** Builds the per-request {@link Context}. Its result is `whippet` in routes and `ctx` in `@server`. */
  readonly context: (request: RequestContext) => Context | Promise<Context>;
  /**
   * Names who a snapshot belongs to, so it cannot be replayed from another account. Used by live components.
   * Optional when `session` is set: it then defaults to the session's public id (decision 0103).
   */
  readonly identity: (ctx: ResolvedContext) => string;
}

/**
 * {@link ContextOptions} of an application with sessions: `identity` may be left to its default, the session id.
 *
 * @example
 * ```ts
 * const options: SessionContextOptions = { context: ({ session }) => ({ user: loadUser(session.data) }), session: {} };
 * ```
 */
export interface SessionContextOptions
  extends Pick<ContextOptions, "context">, Partial<Pick<ContextOptions, "identity">> {
  readonly session: SessionOptions;
}

/**
 * Options of {@link whippet}. `context` and `identity` are required as soon as the application gives
 * {@link Context} a required field, and optional while it has none (decision 0030). With `session`, `identity`
 * is always optional (decision 0103).
 *
 * @example
 * ```ts
 * const options: WhippetOptions = {
 *   secret: Bun.env.WHIPPET_SECRET ?? "",
 *   context: ({ cookie }) => ({ user: currentUser(cookie.session?.value as string | undefined) }),
 *   identity: (ctx) => ctx.user?.id.toString() ?? "guest",
 * };
 * ```
 */
export type WhippetOptions = BaseOptions &
  (object extends Context ? Partial<ContextOptions> : ContextOptions | SessionContextOptions);

/**
 * Options of {@link whippet} that do not depend on the application's {@link Context}.
 *
 * @example
 * ```ts
 * const base: BaseOptions = { secret: [newKey, oldKey], path: "/_whippet" };
 * ```
 */
export interface BaseOptions {
  /**
   * Key for signing snapshots, at least 32 bytes of UTF-8. Pass an array to rotate keys: the first one
   * signs, all of them verify. Every key is checked, and a short one stops the server from starting.
   */
  readonly secret: string | readonly string[];
  /** Where the browser runtime sends actions (milestone 3). Defaults to `/_whippet`. */
  readonly path?: string;
  /** Hide error details from responses. Defaults to `NODE_ENV === "production"`. */
  readonly production?: boolean;
  /** Receives server errors in production together with the id shown to the user. Defaults to `console.error`. */
  readonly log?: (error: unknown, id: string) => void;
  /**
   * Turns on sessions: `session` in routes and `ctx.session` in components. `{}` keeps them in an encrypted
   * cookie for 8 hours. Off when absent (`session.data` is then always `null`).
   */
  readonly session?: SessionOptions;
  /** Where `requireSession` from `whippet-lang/auth` sends signed-out visitors. Defaults to `/login`. */
  readonly auth?: { readonly loginPath?: string };
  /**
   * The check that refuses cross-site `POST`, `PUT`, `PATCH` and `DELETE` requests to every route of the app
   * (decision 0102). On by default; pass options to allow other origins or skip some requests, or `false` to
   * turn it off.
   */
  readonly crossSite?: CrossSiteOptions | false;
}

/**
 * Options of `render` without a layout.
 *
 * @example
 * ```ts
 * render(Login, { error: "Wrong email or password." }, { status: 401 });
 * ```
 */
export interface RenderOptions {
  /** HTTP status of the response. Defaults to 200. */
  readonly status?: number;
}

/**
 * Options of `render` with a layout. The page becomes the layout's `@children`.
 *
 * @example
 * ```ts
 * render(Users, {}, { layout: AdminLayout, layoutProps: { title: "Users", user } });
 * ```
 */
export interface LayoutRenderOptions<LayoutProps> extends RenderOptions {
  readonly layout: Component<LayoutProps>;
  readonly layoutProps: NoInfer<LayoutProps>;
}

/**
 * `render` in a route: renders a component to a `text/html; charset=utf-8` response. Props are checked
 * against the component's props type, and layout props against the layout's.
 *
 * @example
 * ```ts
 * app.get("/login", ({ render }) => render(Login, { error: null }));
 * ```
 */
export interface Render {
  <Props>(component: Component<Props>, props: NoInfer<Props>, options?: RenderOptions): Promise<Response>;
  <Props, LayoutProps>(
    component: Component<Props>,
    props: NoInfer<Props>,
    options: LayoutRenderOptions<LayoutProps>,
  ): Promise<Response>;
}

const DEFAULT_PATH = "/_whippet";
const DEFAULT_LOGIN_PATH = "/login";

function checkPath(path: string): string {
  if (!/^\/[\w\-./]*[\w-]$/.test(path)) {
    throw new Error(`whippet({ path }): ${JSON.stringify(path)} must be an absolute path such as "${DEFAULT_PATH}".`);
  }
  return path;
}

/** Errors that are the server's fault. Validation, parse and not-found errors keep Elysia's own response. */
function isServerFault(code: unknown): boolean {
  return code === "UNKNOWN" || code === "INTERNAL_SERVER_ERROR";
}

function checkLoginPath(path: string): string {
  try {
    return redirect(path).location;
  } catch {
    throw new Error(`whippet({ auth: { loginPath } }): ${JSON.stringify(path)} must be a path such as "/login".`);
  }
}

const FORBIDDEN_PAGE =
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Forbidden</title></head>` +
  `<body><h1>Forbidden</h1><p>You do not have access to this page.</p></body></html>`;

/** Reads and writes the session cookie through Elysia's cookie jar, with the flags of decision 0101. */
function cookieIO(cookie: ElysiaContext["cookie"], config: SessionConfig): CookieIO {
  const flags = { httpOnly: true, sameSite: "lax", path: "/", secure: config.secure } as const;
  // Elysia's jar is a Proxy that returns a Cookie for every name, so this is never undefined at runtime.
  const jar = cookie[config.cookieName];
  return {
    // Elysia turns values that look like JSON into objects; a session cookie never does, so those are ignored.
    read: () => (typeof jar?.value === "string" ? jar.value : undefined),
    write: (value, maxAge) => jar?.set({ ...flags, value, maxAge }),
    remove: () => jar?.set({ ...flags, value: "", maxAge: 0, expires: new Date(0) }),
  };
}

/**
 * Copies the application's context and adds `session` as a non-enumerable property, so spreading or
 * serialising the context never copies the session. A copy, because `context` may return a shared object.
 */
function withSession(context: Context, session: SessionHandle): ResolvedContext {
  if (Object.hasOwn(context, "session")) {
    throw new Error("whippet({ context }): `session` is reserved for the request's session; rename that field.");
  }
  // getPrototypeOf is typed `any`; a prototype is always an object or null.
  const prototype = Object.getPrototypeOf(context) as object | null;
  // Object.create is typed `any`; the copy has every property of `context` and its prototype, and `session` next.
  const copy = Object.create(prototype, Object.getOwnPropertyDescriptors(context)) as ResolvedContext;
  Object.defineProperty(copy, "session", { value: session, enumerable: false });
  return copy;
}

function errorPage(id: string): string {
  // `id` is a UUID from crypto.randomUUID(), so it needs no escaping.
  return (
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Server error</title></head>` +
    `<body><h1>Something went wrong</h1><p>Error id: <code>${id}</code></p></body></html>`
  );
}

/** Takes the options as `Partial` so the default type-checks whether or not the app augmented Context. */
function contextOption(options: Partial<ContextOptions>): ContextOptions["context"] {
  return options.context ?? emptyContext;
}

/** Default `context`. The option is only optional while Context has no required field (see WhippetOptions). */
function emptyContext(): Context {
  // Only reached while Context has no required field (see WhippetOptions), so an empty object is a valid Context.
  // Created from `Object.create(null)` because a literal `{}` would type-check only in that case.
  return Object.create(null) as Context;
}

function logError(error: unknown, id: string): void {
  console.error(`[whippet] error ${id}:`, error);
}

/**
 * Creates the Whippet plugin for Elysia. Adds `whippet` (the resolved {@link Context}), `session` and `render`
 * to every route of the app that uses it, and refuses cross-site requests that could change state. Throws at
 * startup when a secret is shorter than 32 bytes or another option is invalid.
 *
 * @example
 * ```ts
 * import { Elysia } from "elysia";
 * import { whippet } from "whippet-lang/elysia";
 * import Home from "./views/Home.whip";
 *
 * new Elysia()
 *   .use(
 *     whippet({
 *       secret: Bun.env.WHIPPET_SECRET ?? "",
 *       context: ({ cookie }) => ({ user: currentUser(cookie.session?.value as string | undefined) }),
 *       identity: (ctx) => ctx.user?.id.toString() ?? "guest",
 *     }),
 *   )
 *   .get("/", ({ render, whippet }) => render(Home, { name: whippet.user?.name ?? "guest" }))
 *   .listen(3000);
 * ```
 */
export function whippet(options: WhippetOptions) {
  // The path is unused until live components exist, but bad values must stop startup today.
  checkSecret(options.secret);
  checkPath(options.path ?? DEFAULT_PATH);
  const production = options.production ?? Bun.env.NODE_ENV === "production";
  const log = options.log ?? logError;
  const resolveContext = contextOption(options);
  const loginPath = checkLoginPath(options.auth?.loginPath ?? DEFAULT_LOGIN_PATH);
  const sessions = options.session && sessionConfig(options.session, { secret: options.secret, production, loginPath });
  const crossSite = options.crossSite === false ? undefined : crossSiteCheck(options.crossSite);

  const plugin = new Elysia();
  // onRequest is always global in Elysia: it runs before routing, for every request the app receives.
  if (crossSite) plugin.onRequest(({ request }) => crossSite(request));
  return plugin
    .onError({ as: "global" }, ({ error, code }) => {
      if (isRedirect(error)) {
        return new Response(null, { status: error.status, headers: { location: error.location } });
      }
      if (isForbidden(error)) return htmlResponse(FORBIDDEN_PAGE, 403);
      if (!production || !isServerFault(code)) return;
      const id = crypto.randomUUID();
      log(error, id);
      return htmlResponse(errorPage(id), 500);
    })
    .resolve({ as: "global" }, async ({ request, cookie, headers, set, server, path }) => {
      const session = sessions ? await openSession(sessions, cookieIO(cookie, sessions)) : disabledSession(loginPath);
      const context = withSession(
        await resolveContext({ request, cookie, headers, set, server, path, session }),
        session,
      );
      const render: Render = async <Props, LayoutProps>(
        component: Component<Props>,
        props: Props,
        renderOptions?: RenderOptions | LayoutRenderOptions<LayoutProps>,
      ) => {
        const layout =
          renderOptions && "layout" in renderOptions
            ? { component: renderOptions.layout, props: renderOptions.layoutProps }
            : undefined;
        const html = await renderPage(component, props, context, layout);
        return htmlResponse(html, renderOptions?.status);
      };
      return { whippet: context, session, render };
    });
}
