/**
 * The Elysia plugin, published as `whippet-lang/elysia`.
 *
 * It provides `whippet` (the resolved context), `session` and `render` in every route, turns a thrown
 * `redirect()` into a 303 and `notFound()` into a 404, refuses cross-site requests that could change state, and
 * hides error details in production. With `pages` it mounts file routes, with `public` it serves static files
 * (decisions 0111 to 0113). Live components post their actions to `path` (decisions 0170 and 0182).
 */
import { Elysia, type Context as ElysiaContext } from "elysia";
import { parseCookie } from "elysia/cookies";
import { resolve as resolvePath } from "node:path";
import { isNotFound, isRedirect, redirect, type Component, type Context } from "./index";
import { InvalidQuery, renderEntry } from "./router/page";
import { errorPageFor, notFoundPage, scanPages, type PageTable } from "./router/scan";
import { staticFiles } from "./router/static";
import { DEFAULT_PUBLIC_CACHE_CONTROL, type HttpOptions } from "./server/cache";
import { compressResponse } from "./server/compress";
import { isForbidden } from "./server/forbidden";
import { checkSecret, hmacKeys } from "./server/keys";
import { liveConfig, attachLive, type LiveOptions } from "./live/config";
import { handleAction } from "./live/endpoint";
import { identityFor } from "./session/identity";
import { crossSiteCheck, type CrossSiteOptions } from "./server/origin";
import { securityHeaders, type SecurityHeadersOptions } from "./server/headers";
import { healthCheck } from "./server/health";
import type { PageStyles } from "./server/head";
import { htmlResponse, renderPage } from "./server/render";
import { createPageStyles } from "./styles/page";
import { createAssetServer } from "./assets/serve";
import { setAssetBase } from "./assets/value";
import { createRuntimeAsset } from "./client/asset";
import { createClientAsset } from "./client/bundle";
import { createNavigationAsset, navigationConfig, type NavigationOption } from "./client/navigate/server";
import type { TailwindOption } from "./styles/tailwind";
import { disabledSession, openSession, sessionConfig, type CookieIO, type SessionConfig } from "./session/handle";
import type { ResolvedContext, SessionHandle, SessionOptions } from "./session/types";
import type { ContentConfig } from "./content/config";
import { configureContent } from "./content/registry";
import type { PrerenderOptions } from "./prerender/options";
import type { MarkdownConfig } from "./settings";
import { isApiPath, scanApi } from "./router/api-scan";
import { handleApi, jsonError, METHODS } from "./router/api-route";
import { errorPageResponse, errorProps } from "./router/error-page";
import { answerPage, apiError, apiFallbacks, checkPagesOutsideApi } from "./router/file-routes";
import { listMiddleware } from "./router/middleware";
import { checkSiteUrl, type SiteOptions } from "./router/site";
import { sitemapHandler } from "./router/sitemap";
import type { I18nOptions } from "./i18n/config";
import { answerLocalizedPage, localeOfPath, rootResponse } from "./i18n/pages";
import { createI18n, refererLocale, type I18n } from "./i18n/request";
import { checkNoLocaleDirectory, localizedRoutes, splitLocale } from "./i18n/routing";

export type { ContentSecurityPolicy, CspDirective, SecurityHeadersOptions } from "./server/headers";
export type { HttpOptions } from "./server/cache";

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
  /** Where the browser runtime sends actions of live components. Defaults to `/_whippet`. */
  readonly path?: string;
  /**
   * Answers `GET <path>/health` (by default `/_whippet/health`) with `200` and
   * `{ "status": "ok", "buildId": "…", "uptime": 12.5 }`, before sessions and routing, for load balancers and
   * container health checks (decision 0303). Off by default.
   */
  readonly health?: boolean;
  /**
   * Live components (decision 0181): how long a snapshot stays valid (`expiry`, default `"2h"`), the largest
   * action body (`maxBody`, default 1 MiB), the `buildId`, and a `rateLimit` hook called before every action.
   */
  readonly live?: LiveOptions;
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
  /**
   * Security headers on every response (decision 0202): `X-Content-Type-Options`, `Referrer-Policy`,
   * `X-Frame-Options` and `Cross-Origin-Opener-Policy` by default, each turned off with `false`, and an opt-in
   * `contentSecurityPolicy`. `false` turns them all off. A response that sets one of them itself keeps its value.
   */
  readonly securityHeaders?: SecurityHeadersOptions | false;
  /**
   * A directory of file routes, for example `"./app/pages"`: `index.whip` is `/`, `users/[id].whip` is
   * `/users/:id`, `_layout.whip` wraps the pages below it and `404.whip` answers unknown paths (decision 0111).
   * It must be named `pages`. Relative to `root`.
   */
  readonly pages?: string;
  /** A directory of static files served as they are, for example `"./public"` (decision 0113). Relative to `root`. */
  readonly public?: string;
  /** The directory `pages` and `public` are relative to. Defaults to the working directory. */
  readonly root?: string;
  /**
   * Compression and caching (decisions 0252 and 0253). Text responses of 1 KB or more are compressed with Brotli,
   * zstd or gzip when the browser accepts it, and `public/` files get an `ETag`, `Last-Modified` and
   * `Cache-Control: no-cache`. Turn compression off with `{ compress: false }`.
   */
  readonly http?: HttpOptions;
  /**
   * Builds Tailwind CSS 4 and adds it to every page through `@whippetHead` (decision 0154): `true` for
   * `@import "tailwindcss"` with automatic source detection from `root`, which scans `.whip` and `.md` files, or
   * `{ input }` naming the project's own Tailwind stylesheet. Needs `tailwindcss`, `@tailwindcss/postcss` and
   * `postcss` installed.
   */
  readonly tailwind?: TailwindOption;
  /**
   * How `.md` files and `@markdown` blocks compile: a build-time `highlight(code, lang)` for code blocks and
   * `allowHtml` for raw HTML in `.md` files (decision 0160). Read by the loader and `whippet build`.
   */
  readonly markdown?: MarkdownConfig;
  /**
   * Content collections for `content("blog")` from `whippet-lang/content`: the content directory (default
   * `app/content`) and a schema per collection (decision 0163).
   */
  readonly content?: ContentConfig;
  /**
   * Prerenders pages to static HTML in `whippet build` (decision 0165): `true` for every page without route
   * parameters and the pages they link to, or options with more `routes`. Off by default; `whippet build
   * --prerender` turns it on for one build.
   */
  readonly prerender?: boolean | PrerenderOptions;
  /**
   * A directory of server routes, for example `"./app/api"`: `users/[id].ts` is `/api/users/:id` and exports
   * `GET`, `POST`, ... handlers that answer JSON (decision 0210). It must be named `api`. Relative to `root`.
   */
  readonly api?: string;
  /**
   * A directory of middleware that runs before every page and server route, in file name order, for example
   * `"./app/middleware"` (decision 0212). Relative to `root`.
   */
  readonly middleware?: string;
  /**
   * The site's public address, for canonical links and Open Graph URLs in `@whippetHead` and for `/sitemap.xml`
   * (decisions 0214 and 0215).
   */
  readonly site?: SiteOptions;
  /**
   * Smooth page navigation (decisions 0011 and 0310 to 0319): same-origin links and GET forms fetch the next page
   * and swap it in place, without a full load. Off by default; `true` uses the defaults
   * (`{ prefetch: "hover", progress: true, cache: 10 }`). Pages need `@whippetHead`.
   */
  readonly navigation?: NavigationOption;
  /**
   * Internationalization (decisions 0290 to 0299): every page is also served under `/<locale>/...`, `t()` from
   * `whippet-lang/i18n` reads the catalogs in `app/locales`, and `@whippetHead` writes `hreflang` links.
   */
  readonly i18n?: I18nOptions;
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

const NOT_FOUND_PAGE =
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Not found</title></head>` +
  `<body><h1>Not found</h1><p>There is no page at this address.</p></body></html>`;

const BAD_REQUEST_PAGE =
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Bad request</title></head>` +
  `<body><h1>Bad request</h1><p>The address has a query string this page does not accept.</p></body></html>`;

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

/** The `identity` option, read through `Partial` like {@link contextOption}. */
function identityOption(options: Partial<ContextOptions>): ContextOptions["identity"] | undefined {
  return options.identity;
}

/** Default `context`. The option is only optional while Context has no required field (see WhippetOptions). */
function emptyContext(): Context {
  // Only reached while Context has no required field (see WhippetOptions), so an empty object is a valid Context.
  // Created from `Object.create(null)` because a literal `{}` would type-check only in that case.
  return Object.create(null) as Context;
}

/** The query string as Elysia passes it to routes without a schema: the last value of each name. */
function queryOf(request: Request): Record<string, string> {
  return Object.fromEntries(new URL(request.url).searchParams);
}

function redirectResponse(error: { readonly status: number; readonly location: string }): Response {
  return new Response(null, { status: error.status, headers: { location: error.location } });
}

/**
 * The 404 response: the nearest `404.whip` with its layouts, or a plain page. A `404.whip` that itself calls
 * `notFound()` gets the plain page, so it can never loop; one that redirects (a signed-in layout) redirects.
 */
async function notFoundResponse(
  table: PageTable | null,
  request: Request,
  context: ResolvedContext,
  styles: PageStyles,
  i18n: I18n | null,
  site: string | null,
): Promise<Response> {
  const path = new URL(request.url).pathname;
  // With i18n, `/de/users/x` finds the 404 page of `/users/x` and renders it in German (decision 0294).
  const localized = i18n === null ? null : localeOfPath(path, i18n.config, site);
  const entry = table === null ? null : notFoundPage(table, localized?.path ?? path);
  if (entry !== null) {
    try {
      const page = { params: {}, query: queryOf(request), context, styles, path, locale: localized?.locale ?? null };
      const render = () => renderEntry(entry, page);
      const html = await (i18n === null || localized === null ? render() : i18n.run(localized.locale.locale, render));
      return htmlResponse(html, 404);
    } catch (error) {
      if (isRedirect(error)) return redirectResponse(error);
      if (!isNotFound(error)) throw error;
    }
  }
  return htmlResponse(NOT_FOUND_PAGE, 404);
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
  checkSecret(options.secret);
  const actionPath = checkPath(options.path ?? DEFAULT_PATH);
  const production = options.production ?? Bun.env.NODE_ENV === "production";
  const log = options.log ?? logError;
  const resolveContext = contextOption(options);
  const loginPath = checkLoginPath(options.auth?.loginPath ?? DEFAULT_LOGIN_PATH);
  const sessions = options.session && sessionConfig(options.session, { secret: options.secret, production, loginPath });
  const crossSite = options.crossSite === false ? undefined : crossSiteCheck(options.crossSite);
  // The action endpoint always checks the origin, even with `crossSite: false`; `skip` never applies to it.
  const actionCrossSite = crossSiteCheck(
    options.crossSite ? { allowOrigins: options.crossSite.allowOrigins ?? [] } : {},
  );
  const live = liveConfig(options.live ?? {}, {
    keys: hmacKeys(options.secret, "snapshot"),
    identity: identityFor(identityOption(options), sessions !== undefined),
    production,
    log,
  });
  const extraHeaders = securityHeaders(options.securityHeaders);
  const root = resolvePath(options.root ?? process.cwd());
  // Scanned now, so a bad file name or a duplicate route stops the server from starting.
  const table = options.pages === undefined ? null : scanPages(resolvePath(root, options.pages));
  // Server routes, global middleware and the site address (decisions 0210 to 0215), checked at startup too.
  const apiTable = options.api === undefined ? null : scanApi(resolvePath(root, options.api));
  if (apiTable !== null && table !== null) checkPagesOutsideApi(table);
  const globalMiddleware =
    options.middleware === undefined ? [] : listMiddleware(resolvePath(root, options.middleware));
  const site = options.site === undefined ? null : checkSiteUrl(options.site.url);
  const i18n = options.i18n === undefined ? null : createI18n(options.i18n, root);
  if (i18n !== null && table !== null) {
    checkNoLocaleDirectory(
      table.pages.map((entry) => entry.path),
      i18n.config,
    );
  }
  const sitemap = sitemapHandler(table, options.site, options.prerender, i18n?.config ?? null);
  // Runs `fn` with the request's locale current: the URL's prefix, else the page an action came from.
  const inLocale = <T>(request: Request, fn: () => Promise<T>): Promise<T> => {
    if (i18n === null) return fn();
    const split = splitLocale(new URL(request.url).pathname, i18n.config);
    return i18n.run(split.prefixed ? split.locale : refererLocale(request, i18n.config), fn);
  };
  const compress = options.http?.compress ?? true;
  const serveStatic =
    options.public === undefined
      ? null
      : staticFiles(resolvePath(root, options.public), {
          compress,
          cacheControl: options.http?.publicCacheControl ?? DEFAULT_PUBLIC_CACHE_CONTROL,
        });
  // The browser runtime, linked from `@whippetHead` on pages with a live component (decisions 0191 and 0192),
  // and each page's client modules (decision 0271).
  const runtime = createRuntimeAsset({ root, production, path: options.path ?? DEFAULT_PATH });
  const client = createClientAsset({ root, production, path: options.path ?? DEFAULT_PATH, runtime: runtime.url });
  // The navigation script, linked from every page's `@whippetHead` when `navigation` is on (decision 0311).
  const navigationOptions = navigationConfig(options.navigation);
  const navigation =
    navigationOptions === null
      ? null
      : createNavigationAsset({
          root,
          production,
          path: options.path ?? DEFAULT_PATH,
          config: navigationOptions,
          buildId: () => live.buildId,
        });
  // Component styles and Tailwind for `@whippetHead`, and the stylesheets a build extracted (decision 0152).
  const pageStyles = createPageStyles({
    root,
    production,
    path: options.path ?? DEFAULT_PATH,
    ...(options.tailwind === undefined ? {} : { tailwind: options.tailwind }),
    live: async () => runtime.stylesheet() + (await runtime.script()),
    client: client.script,
    ...(navigation === null ? {} : { navigation: navigation.head }),
  });
  // Imported images and fonts under `<path>/assets/` (decisions 0370 and 0371).
  setAssetBase(options.path ?? DEFAULT_PATH);
  const serveAssets = createAssetServer({ root, production, path: options.path ?? DEFAULT_PATH, compress });
  // `content("blog")` in a `@route` load reads the collections of the app that was created last (decision 0163).
  configureContent({ root, content: options.content ?? {}, markdown: options.markdown ?? {} });

  // The resolved context of each request, so `onError` can render a 404 page with it.
  const contexts = new WeakMap<Request, ResolvedContext>();
  const resolveRequest = async (request: Omit<RequestContext, "session">): Promise<ResolvedContext> => {
    const session = sessions
      ? await openSession(sessions, cookieIO(request.cookie, sessions))
      : disabledSession(loginPath);
    const context = withSession(await resolveContext({ ...request, session }), session);
    attachLive(context, live);
    contexts.set(request.request, context);
    return context;
  };

  const plugin = new Elysia();
  // onRequest is always global in Elysia: it runs before routing, for every request the app receives.
  // Headers go first, so the refusals and files answered by the hooks below carry them too.
  if (Object.keys(extraHeaders).length > 0) {
    plugin.onRequest(({ set }) => void Object.assign(set.headers, extraHeaders));
  }
  if (options.health === true) {
    const health = healthCheck(actionPath, () => live.buildId);
    plugin.onRequest(({ request }) => health(request) ?? undefined);
  }
  if (crossSite) plugin.onRequest(({ request }) => crossSite(request));
  if (serveStatic) plugin.onRequest(async ({ request }) => (await serveStatic(request)) ?? undefined);
  // Only a production build has extracted stylesheets to serve.
  if (production) plugin.onRequest(async ({ request }) => (await pageStyles.serve(request)) ?? undefined);
  plugin.onRequest(async ({ request }) => (await serveAssets(request)) ?? undefined);
  plugin.onRequest(async ({ request }) => {
    const script =
      (await runtime.serve(request)) ?? (await client.serve(request)) ?? (await navigation?.serve(request)) ?? null;
    // Answered before routing, so the compression hook below never sees it.
    return script === null ? undefined : compress ? compressResponse(request, script) : script;
  });
  // Pages, errors and the app's own responses; the files answered above compress themselves (decision 0252).
  if (compress) {
    plugin.mapResponse({ as: "global" }, ({ request, responseValue }) =>
      responseValue instanceof Response ? compressResponse(request, responseValue) : undefined,
    );
  }
  const app = plugin
    .onError({ as: "global" }, async ({ error, code, request, cookie, headers, set, server, path }) => {
      if (isRedirect(error)) return redirectResponse(error);
      // Everything under /api answers in JSON once the app has server routes (decision 0213).
      if (apiTable !== null && isApiPath(new URL(request.url).pathname)) {
        return apiError(error, code, { production, log });
      }
      if (isForbidden(error)) return htmlResponse(FORBIDDEN_PAGE, 403);
      if (error instanceof InvalidQuery) return htmlResponse(BAD_REQUEST_PAGE, 400);
      const unrouted =
        code === "NOT_FOUND" && table !== null && (request.method === "GET" || request.method === "HEAD");
      // A request that matched no route never reached `resolve`, so its context is built here.
      const contextOf = async (): Promise<ResolvedContext> => {
        const found = contexts.get(request);
        if (found !== undefined) return found;
        // Elysia leaves `cookie` undefined for a request that matched no route, whatever its type says.
        const jar = (cookie as typeof cookie | undefined) ?? (await parseCookie(set, request.headers.get("cookie")));
        return resolveRequest({ request, cookie: jar, headers, set, server, path });
      };
      if (isNotFound(error) || unrouted) {
        return notFoundResponse(table, request, await contextOf(), pageStyles.styles, i18n, site);
      }
      if (!isServerFault(code)) return;
      // The nearest error.whip answers in development too, with the error's message (decision 0213).
      const localized = i18n === null ? null : localeOfPath(new URL(request.url).pathname, i18n.config, site);
      const pagePath = localized?.path ?? new URL(request.url).pathname;
      const custom = table !== null && errorPageFor(table, pagePath) !== null ? table : null;
      if (!production && custom === null) return;
      const id = crypto.randomUUID();
      log(error, id);
      const props = errorProps(error, id, production);
      const page =
        custom === null
          ? null
          : await contextOf()
              .then((context) =>
                inLocale(request, () =>
                  errorPageResponse(custom, request, context, pageStyles.styles, props, site, localized),
                ),
              )
              .catch(() => null);
      if (page !== null) return page;
      if (!production) return;
      return htmlResponse(errorPage(id), 500);
    })
    .resolve({ as: "global" }, async ({ request, cookie, headers, set, server, path }) => {
      const context = await resolveRequest({ request, cookie, headers, set, server, path });
      const session = context.session;
      const render: Render = async <Props, LayoutProps>(
        component: Component<Props>,
        props: Props,
        renderOptions?: RenderOptions | LayoutRenderOptions<LayoutProps>,
      ) => {
        const layout =
          renderOptions && "layout" in renderOptions
            ? { component: renderOptions.layout, props: renderOptions.layoutProps }
            : undefined;
        const html = await inLocale(request, () => renderPage(component, props, context, layout, pageStyles.styles));
        return htmlResponse(html, renderOptions?.status);
      };
      return { whippet: context, session, render };
    });
  // Not parsed by Elysia: the endpoint reads the body itself, so it can stop at `maxBody` (decision 0182).
  app.post(
    actionPath,
    ({ request, whippet: context }) => inLocale(request, () => handleAction(request, context, live, actionCrossSite)),
    {
      parse: "none",
    },
  );
  for (const entry of table?.pages ?? []) {
    // With i18n, each page is registered once per locale: `/about` and `/de/about` (decision 0291).
    const routes: readonly (readonly [string | null, string])[] =
      i18n === null ? [[null, entry.path]] : localizedRoutes(entry.path, i18n.config);
    for (const [locale, path] of routes) {
      // Async, so Elysia awaits the answer and a thrown redirect or 404 reaches its error hook.
      app.get(path, async ({ whippet: context, params, query, request }) => {
        const input = {
          request,
          params,
          query,
          context,
          styles: pageStyles.styles,
          middleware: globalMiddleware,
          site,
        };
        return i18n === null || locale === null
          ? await answerPage(entry, input)
          : await answerLocalizedPage(entry, input, i18n, locale);
      });
    }
  }
  // Under the `prefix` strategy no page lives at `/`; it redirects to a locale.
  if (i18n?.config.strategy === "prefix" && table?.pages.some((entry) => entry.path === "/") === true) {
    app.get("/", ({ request }) => rootResponse(request, i18n));
  }
  // Every method a server route may export is registered, so a missing one is a 405 with `Allow` (decision 0210).
  for (const entry of apiTable?.routes ?? []) {
    for (const method of METHODS) {
      // In the locale of the page that called it (its `Referer`), so middleware and handlers may call `t()`.
      app.route(method, entry.path, ({ whippet: context, params, query, body, request }) =>
        inLocale(request, () =>
          handleApi(entry, { request, params, query, body, context, middleware: globalMiddleware }),
        ),
      );
    }
  }
  for (const path of apiTable === null ? [] : apiFallbacks(apiTable)) {
    for (const method of METHODS) app.route(method, path, () => jsonError(404, "Not found"));
  }
  if (sitemap !== null) app.get("/sitemap.xml", sitemap);
  return app;
}
