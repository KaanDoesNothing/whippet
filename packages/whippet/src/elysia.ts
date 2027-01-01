/**
 * The Elysia plugin, published as `whippet-lang/elysia`.
 *
 * It provides `whippet` (the resolved context), `session` and `render` in every route, turns a thrown
 * `redirect()` into a 303 and `notFound()` into a 404, refuses cross-site requests that could change state, and
 * hides error details in production. With `pages` it mounts file routes, with `public` it serves static files
 * (decisions 0111 to 0113). Live components post their actions to `path` (decisions 0170 and 0182).
 */
import { enterDataScope } from "./data/scope";
import { Elysia, t, type Context as ElysiaContext } from "elysia";
import { parseCookie } from "elysia/cookies";
import { resolve as resolvePath } from "node:path";
import { isNotFound, isRedirect, redirect, type Component, type Context } from "./index";
import { InvalidQuery, isMissingLocale, renderEntry } from "./router/page";
import { MISSING_LOCALE_HEADER } from "./router/page-info";
import { errorPageFor, notFoundPage, scanPages, type PageTable } from "./router/scan";
import { staticFiles } from "./router/static";
import { DEFAULT_PUBLIC_CACHE_CONTROL, type HttpOptions } from "./server/cache";
import { compressResponse } from "./server/compress";
import { isForbidden } from "./server/forbidden";
import { checkSecret, hmacKeys } from "./server/keys";
import { liveConfig, attachLive, type LiveOptions } from "./live/config";
import { actionFailure, handleAction } from "./live/endpoint";
import { formPostGuard } from "./forms/body";
import { configureForms, type UploadsOptions } from "./forms/config";
import { handleUpload } from "./forms/live-upload";
import { realtimeConfig, type RealtimeOptions } from "./realtime/config";
import { createPushAsset } from "./realtime/push-asset";
import { streamScript } from "./server/stream-script";
import { mayStream } from "./server/stream";
import { attachSignal, cancelledResponse, isCancellation, isCancelled } from "./server/cancel";
import { createHelpersAsset } from "./client/helpers/asset";
import { createHelperScripts } from "./client/ui/asset";
import { setAppI18n } from "./i18n/app";
import { isSocketFile, socketRoute } from "./realtime/socket";
import { handleEvents } from "./realtime/stream";
import { identityFor } from "./session/identity";
import { crossSiteCheck, type CrossSiteOptions } from "./server/origin";
import { securityHeaders, type SecurityHeadersOptions } from "./server/headers";
import { healthCheck, type Readiness } from "./server/health";
import { overloadGate } from "./server/overload";
import { isDraining } from "./server/readiness";
import { logger, requestId } from "./log/index";
import { telemetryConfig, type TelemetryOptions } from "./telemetry/config";
import { metricsEndpoint } from "./telemetry/endpoint";
import {
  answeredEarly,
  noteStatus,
  requestArrived,
  requestFinished,
  requestStarted,
  traceFields,
} from "./telemetry/http";
import { gauge } from "./telemetry/metrics";
import { startTelemetry } from "./telemetry/runtime";
import { jobsState } from "./jobs/state";
import { maintenanceGate } from "./maintenance/gate";
import { maintenanceStorage } from "./maintenance/state";
import type { PageStyles } from "./server/head";
import { htmlResponse, renderPage } from "./server/render";
import { withFetchScope } from "./server/fetch";
import { SPA_ENV, fetchLimits, fetchOrigins, type FetchConfigOptions } from "./fetch-config";
import { isServerless } from "./serverless";
import { createPageStyles } from "./styles/page";
import { createAssetServer } from "./assets/serve";
import { setAssetBase } from "./assets/value";
import { createRuntimeAsset } from "./client/asset";
import { createClientAsset } from "./client/bundle";
import type { ViteOption } from "./vite/option";
import { usesViteDev, viteClient, viteRuntime } from "./vite/dev-tags";
import { createNavigationAsset, navigationConfig, type NavigationOption } from "./client/navigate/server";
import type { TailwindOption } from "./styles/tailwind";
import { disabledSession, openSession, sessionConfig, type CookieIO, type SessionConfig } from "./session/handle";
import type { ResolvedContext, SessionHandle, SessionOptions } from "./session/types";
import type { ContentConfig } from "./content/config";
import { configureContent } from "./content/registry";
import type { PrerenderOptions } from "./prerender/options";
import { claimPrerendered } from "./prerender/serve";
import { PROBE } from "./prerender/not-found";
import type { MarkdownConfig } from "./settings";
import { isApiPath, scanApi } from "./router/api-scan";
import { handleApi, jsonError, METHODS, routeMaxBody } from "./router/api-route";
import { bodyLimit, TOO_LARGE } from "./router/body-limit";
import type { Blueprints } from "./blueprints/define";
import { blueprintRoutes } from "./blueprints/handle";
import { parseSize } from "./server/size";
import { errorCode, isServerFault } from "./router/error-code";
import { errorPageResponse, errorProps } from "./router/error-page";
import { answerPage, apiError, apiFallbacks, checkPagesOutsideApi } from "./router/file-routes";
import { middlewareFiles } from "./router/middleware";
import { sourcesOf, type RouteSource } from "./router/sources";
import { layeredFiles } from "./router/static";
import { headTags, type HeadOptions } from "./server/head-tags";
import { checkResolved } from "./modules/unresolved";
import { checkSiteUrl, type SiteOptions } from "./router/site";
import { configureSite } from "./router/site-url";
import { sitemapHandler } from "./router/sitemap";
import { robotsResponse } from "./router/robots";
import { createExtras } from "./extras";
import type { ColorModeOption } from "./color-mode/server";
import type { FontsOptions } from "./fonts/options";
import type { OgOptions } from "./og/serve";
import { i18nOf, type I18nOptions } from "./i18n/config";
import { answerLocalizedPage, localeOfPath, rootResponse } from "./i18n/pages";
import { createI18n, refererLocale, type I18n } from "./i18n/request";
import { checkNoLocaleDirectory, localizedRoutes, localizePath, splitLocale } from "./i18n/routing";
import { createEngine, type EngineOptions } from "./engine";
import type { AutoImportsOptions } from "./auto-imports/config";
import { recordRoutes, tracing } from "./devtools/trace";
import { accountsSetup } from "./accounts/plugin";
import type { AccountsOptions } from "./accounts/options";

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
export interface BaseOptions extends EngineOptions {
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
   * container health checks (decision 0303). Also `<path>/health/live` (the process runs) and `<path>/health/ready`
   * (`503` while starting, draining or overloaded, decision 0709). Off by default.
   */
  readonly health?: boolean;
  /**
   * Live components (decision 0181): how long a snapshot stays valid (`expiry`, default `"2h"`), the largest
   * action body (`maxBody`, default 1 MiB), the `buildId`, and a `rateLimit` hook called before every action.
   */
  readonly live?: LiveOptions;
  /**
   * Server push and WebSocket routes (decisions 0423 to 0427): `maxConnections` (push streams, default 10 000),
   * `maxMessage` (WebSocket messages, default `"64kb"`) and the `broker` that carries `publish()` between
   * processes. `false` turns the push stream off.
   */
  readonly realtime?: RealtimeOptions | false;
  /**
   * Form posts and file uploads (decisions 0453 to 0456): `maxRequestSize` (largest form post, default `"16mb"`,
   * checked before the body is read), `maxFileSize` (default `"8mb"`), the allowed `types` (default: images) and
   * the `storage` files go to (default `diskUploads("data/uploads")`).
   */
  readonly uploads?: UploadsOptions;
  /** Hide error details from responses. Defaults to `NODE_ENV === "production"`. */
  readonly production?: boolean;
  /**
   * OpenTelemetry traces and metrics (decisions 0720 to 0729): `serviceName`, the `exporter` (`"otlp"`, `"console"`
   * or `false`), the collector `endpoint` and `headers`, the `sampleRate`, and `metrics` (`endpoint: true` answers
   * `<path>/metrics` for Prometheus). `OTEL_*` environment variables win. Off when absent.
   *
   * @example
   * ```ts
   * defineConfig({ telemetry: { serviceName: "shop", endpoint: "http://otel-collector:4318" } });
   * ```
   */
  readonly telemetry?: TelemetryOptions | boolean;
  /**
   * Receives server errors together with the id shown to the user. Defaults to an `error` record through the
   * `logging` channels, with the id as `requestId`; set `logging` rather than this to choose where errors go.
   * Named `onError` so it is not mistaken for `logging` (decision 0640).
   *
   * @example
   * ```ts
   * defineConfig({ onError: (error, id) => reportToTracker(error, { id }) });
   * ```
   */
  readonly onError?: (error: unknown, id: string) => void;
  /**
   * Turns on sessions: `session` in routes and `ctx.session` in components. `{}` keeps them in an encrypted
   * cookie for 8 hours. Off when absent (`session.data` is then always `null`).
   */
  readonly session?: SessionOptions;
  /** Where `requireSession` from `whippet-lang/auth` sends signed-out visitors. Defaults to `/login`. */
  readonly auth?: { readonly loginPath?: string };
  /**
   * Accounts (decisions 0560 to 0569): `true` or `{ store, routes, hooks, handlers, providers, ... }`. Sign-up,
   * sign-in, password reset, email confirmation, remember me, settings and API tokens, with ready pages under
   * `/auth`. Needs `session` and `email`. `auth.loginPath` then defaults to the sign-in page.
   */
  readonly accounts?: boolean | AccountsOptions;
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
   * It must be named `pages`. Relative to `root`. A list merges several folders by path, later ones winning, and
   * may place single files at a route (`{ path: "/stats", file }`); layers and modules use it (decision 0433).
   * Default with `whippet.config.ts`: `app/pages` when that folder exists.
   */
  readonly pages?: string | readonly RouteSource[];
  /**
   * A directory of static files served as they are, for example `"./public"` (decision 0113). Relative to `root`.
   * A list (layers, decision 0433) serves the same path from the last folder that has it. Default with
   * `whippet.config.ts`: `public` when that folder exists.
   */
  readonly public?: string | readonly string[];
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
   * Vite as the pipeline for browser scripts (decisions 0476 and 0477): `whippet build` makes them with
   * `vite build`, and `whippet dev` serves them from Vite's dev server. `true` uses `vite.config.*` if there is one;
   * `{ config }` names the Vite config file. Needs `vite` installed.
   */
  readonly vite?: ViteOption;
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
   * Default with `whippet.config.ts`: `app/api` when that folder exists.
   */
  readonly api?: string | readonly RouteSource[];
  /**
   * REST endpoints under `/api/<model>` for the models that opt in, made by `defineBlueprints` from
   * `whippet-lang/data` (decisions 0600 to 0605). A file in `app/api` at the same path replaces one.
   */
  readonly blueprints?: Blueprints;
  /**
   * A directory of middleware that runs before every page and server route, in file name order, for example
   * `"./app/middleware"` (decision 0212). Relative to `root`. A list holds folders and single files, run in its
   * order (decision 0432). Default with `whippet.config.ts`: `app/middleware` when that folder exists.
   */
  readonly middleware?: string | readonly string[];
  /**
   * The site's public address, for canonical links and Open Graph URLs in `@whippetHead` and for `/sitemap.xml`
   * (decisions 0214 and 0215). Its origin is also the page's own origin for `fetch` lines; without it the page cache
   * keys on the request's host (decision 0817).
   */
  readonly site?: SiteOptions;
  /**
   * Smooth page navigation (decisions 0011 and 0310 to 0319): same-origin links and GET forms fetch the next page
   * and swap it in place, without a full load. Off by default; `true` uses the defaults
   * (`{ prefetch: "hover", progress: true, cache: 10 }`). Pages need `@whippetHead`.
   */
  readonly navigation?: NavigationOption;
  /**
   * `fetch` lines in templates (decisions 0500 to 0509): `origins` lists the other origins they may call. The page's
   * own origin and `runtimeConfig.public.apiBase`'s are always allowed; the list is added to the policy's
   * `connect-src`. `timeout` (10 s) and `maxSize` (5 MiB) bound each line on the server (decision 0816).
   */
  readonly fetch?: FetchConfigOptions;
  /**
   * Internationalization (decisions 0290 to 0299): every page is also served under `/<locale>/...`, `t()` from
   * `whippet-lang/i18n` reads the catalogs in `app/locales`, and `@whippetHead` writes `hreflang` links.
   */
  readonly i18n?: I18nOptions;
  /**
   * Opt-in auto-imports (decisions 0445 to 0447): components in `components` folders (PascalCase file names) and
   * the listed `helpers` can be used without `@import`. Read by the loader, `whippet check`, the ESLint parser
   * and the language server. Off by default; explicit `@import` lines always win.
   */
  readonly autoImports?: AutoImportsOptions;
  /**
   * `<meta>`, `<link>` and `<script src>` tags for every page's `@whippetHead` (decision 0434). Inline scripts
   * are refused, so a strict Content-Security-Policy keeps working.
   */
  readonly head?: HeadOptions;
  /**
   * Self-hosted fonts (decisions 0461 and 0462): `{ families: [{ name: "Inter", weights: [400, 700], source:
   * "google" }] }`. Files are downloaded when the site builds (cached in `.whippet/fonts` in development) and served
   * by the site, with `font-display: swap`, a preload of the main file and size-adjusted fallbacks.
   */
  readonly fonts?: FontsOptions;
  /**
   * Light and dark mode without a flash (decisions 0464 and 0465): `true`, or `{ default, storageKey, attribute }`.
   * A small blocking script sets `light` or `dark` on `<html>` before the first paint; `colorMode` from
   * `whippet-lang/client` changes it.
   */
  readonly colorMode?: ColorModeOption;
  /**
   * Generated Open Graph images (decisions 0466 and 0467): `{ template, fonts }`. A page that loads `og` gets a
   * 1200 × 630 PNG rendered from the template as its preview image. Needs `@resvg/resvg-wasm`.
   */
  readonly og?: OgOptions;
  /**
   * Toasts (decision 0513): `true` adds an accessible toast region to every page and shows a toast for each
   * `dispatch("toast", { message, tone })` of an action. `toast()` from `whippet-lang/client` works without it.
   */
  readonly toasts?: boolean;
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
    throw new Error(`whippet: path: ${JSON.stringify(path)} must be an absolute path such as "${DEFAULT_PATH}".`);
  }
  return path;
}

function checkLoginPath(path: string): string {
  try {
    return redirect(path).location;
  } catch {
    throw new Error(`whippet: auth.loginPath: ${JSON.stringify(path)} must be a path such as "/login".`);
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
    throw new Error("whippet: context: `session` is reserved for the request's session. Rename that field.");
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
      // The static build's 404.html is served at every missing address, so it must not link to the made-up path
      // it was rendered for (a language switcher built from `page.path` would): it renders as the home page's.
      // Each language's `404.html` renders as that language's home page (decision 0926).
      const probed = (localized?.path ?? path) === PROBE;
      const home = localized === null || i18n === null ? "/" : localizePath("/", localized.locale.locale, i18n.config);
      const shown = probed ? home : path;
      const page = {
        params: {},
        query: queryOf(request),
        context,
        styles,
        path: shown,
        locale: localized?.locale ?? null,
      };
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

/** Whether handling a request set a cookie through Elysia's jar, so its response must not be cached (0413). */
function wroteCookie(set: ElysiaContext["set"]): () => boolean {
  return () => Object.keys(set.cookie ?? {}).length > 0;
}

function logError(error: unknown, id: string): void {
  // Through the `logging` channels, with the id shown to the visitor as the request id (decision 0584).
  logger().error("server error", { requestId: id, error });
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
  checkResolved(options);
  checkSecret(options.secret);
  const actionPath = checkPath(options.path ?? DEFAULT_PATH);
  const production = options.production ?? Bun.env.NODE_ENV === "production";
  const log = options.onError ?? logError;
  const resolveContext = contextOption(options);
  // Accounts (decision 0560): checked at startup; its sign-in page is where signed-out visitors go by default.
  const accounts = accountsSetup(options, { production, log });
  const loginPath = checkLoginPath(options.auth?.loginPath ?? accounts?.loginPath ?? DEFAULT_LOGIN_PATH);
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
  const realtime = options.realtime === false ? null : realtimeConfig(options.realtime ?? {});
  // WebSocket upgrades are GET requests, so their origin check covers every method (decision 0427).
  const socketCrossSite = crossSiteCheck(
    options.crossSite ? { allowOrigins: options.crossSite.allowOrigins ?? [] } : {},
    "all",
  );
  const root = resolvePath(options.root ?? process.cwd());
  // Keys and limits for `whippet-lang/forms`; a bad `uploads` option stops the server here (decision 0453).
  const forms = configureForms({
    secret: options.secret,
    production,
    identity: live.identity,
    root,
    // The project's own public folder, the last of a layered list (decision 0433).
    publicDir: options.public === undefined ? null : (sourcesOf(root, options.public).at(-1) ?? null),
    uploads: options.uploads,
  });
  // The body limit of server routes, also for bodies without `Content-Length` (decision 0480).
  const maxBody = parseSize(options.http?.maxBody ?? "1mb", "http.maxBody");
  // Why a server route's params schema refused a request, in development (decision 0481).
  const warn = production
    ? undefined
    : (message: string) => {
        console.warn(message);
      };
  // Scanned now, so a bad file name or a duplicate route stops the server from starting.
  // With `i18n`, `about.fr.md` is the French text of `about.md` (decision 0922).
  const table = options.pages === undefined ? null : scanPages(sourcesOf(root, options.pages), i18nOf(options));
  // Server routes, global middleware and the site address (decisions 0210 to 0215), checked at startup too.
  const apiTable = options.api === undefined ? null : scanApi(sourcesOf(root, options.api));
  if (apiTable !== null && table !== null) checkPagesOutsideApi(table);
  const globalMiddleware = options.middleware === undefined ? [] : middlewareFiles(sourcesOf(root, options.middleware));
  // The DevTools panel lists the routes; only under `whippet dev` (decision 0441).
  // Blueprint endpoints (decision 0601), except the paths the app's own server routes answer.
  const blueprints =
    options.blueprints === undefined
      ? []
      : blueprintRoutes(options.blueprints, { taken: apiTable?.routes ?? [], production, log });
  const blueprintEntries = [...new Set(blueprints.map((route) => route.path))].map((path) => ({
    path,
    file: `(blueprint ${path.split("/")[2] ?? ""})`,
  }));
  if (tracing()) {
    recordRoutes({
      pages: table?.pages ?? [],
      api: [...(apiTable?.routes ?? []), ...blueprintEntries],
      middleware: globalMiddleware,
    });
  }
  const site = options.site === undefined ? null : checkSiteUrl(options.site.url);
  // Absolute links from jobs, tasks and listeners, which have no request (decision 0902).
  configureSite({ url: site, production });
  const i18n = options.i18n === undefined ? null : createI18n(options.i18n, root);
  // Emails rendered outside a request in a given locale use the app's catalogs (decision 0595).
  if (i18n !== null) setAppI18n(i18n);
  // Storage, runtime config, route rules and tasks (decisions 0400 to 0419); a bad option stops startup here.
  const engine = createEngine(options, {
    root,
    production,
    cacheByHost: site === null,
    buildId: () => live.buildId,
    ...(i18n === null ? {} : { pathOf: (path: string) => splitLocale(path, i18n.config).path }),
  });
  // Traces and metrics (decision 0724); `whippet dev` records spans for the DevTools waterfall without exporting.
  const telemetryOptions = telemetryConfig(options.telemetry, Bun.env);
  const telemetry = startTelemetry(telemetryOptions, {
    warn: (message) => {
      engine.log.warn(message);
    },
    info: (message, fields) => {
      engine.log.info(message, fields);
    },
    devtools: tracing(),
    redact: options.logging?.redact ?? [],
    // Log records are exported from the same level the channels default to (decision 0761).
    logLevel: options.logging?.level ?? (production ? "info" : "debug"),
  });
  if (telemetryOptions?.metrics === true) {
    gauge("whippet.live.connections", { description: "Open push streams.", unit: "{connection}" }, () => [
      { value: realtime?.open ?? 0 },
    ]);
    gauge("whippet.jobs.queue.depth", { description: "Jobs by state.", unit: "{job}" }, async () =>
      Object.entries(await jobsState().backend.counts()).map(([state, value]) => ({
        value,
        attributes: { "whippet.job.state": state },
      })),
    );
  }
  // Origins `fetch` lines may call, also allowed in the policy's `connect-src` (decision 0507).
  const apiBase: unknown = Reflect.get(engine.config.public, "apiBase");
  const allowedOrigins = fetchOrigins(options.fetch, apiBase);
  // Time and size limits of server-side lines (decision 0816); the page's own origin is `site.url`'s (0817).
  const fetchLimit = fetchLimits(options.fetch);
  const siteOrigin = site === null ? null : new URL(site).origin;
  const extraHeaders = securityHeaders(options.securityHeaders, allowedOrigins);
  // `whippet build --static --spa` renders every page as a shell (decision 0508).
  const spa = Bun.env[SPA_ENV] === "1";
  if (i18n !== null && table !== null) {
    checkNoLocaleDirectory(
      table.pages.map((entry) => entry.path),
      i18n.config,
    );
  }
  const sitemap = sitemapHandler(table, options.site, options.prerender, i18n?.config ?? null);
  // Runs `fn` with the request's context current, so `can(...)` in a template finds its user (decision 0565).
  const inAccounts = <T>(context: ResolvedContext, fn: () => Promise<T>): Promise<T> =>
    accounts === null ? fn() : accounts.runtime.inScope(context, fn);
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
      : layeredFiles(
          sourcesOf(root, options.public).map((dir) =>
            staticFiles(dir, {
              compress,
              cacheControl: options.http?.publicCacheControl ?? DEFAULT_PUBLIC_CACHE_CONTROL,
            }),
          ),
        );
  // The browser runtime, linked from `@whippetHead` on pages with a live component (decisions 0191 and 0192),
  // and each page's client modules (decision 0271).
  // Under `whippet dev` with `vite` on, Vite's dev server serves the runtime and client modules (decision 0477).
  const viteDev = usesViteDev(options.vite, production);
  const bunRuntime = createRuntimeAsset({ root, production, path: options.path ?? DEFAULT_PATH });
  const runtime = viteDev ? viteRuntime(bunRuntime, options.path ?? DEFAULT_PATH) : bunRuntime;
  // The toasts and shortcuts scripts, linked only from pages that need them (decision 0517).
  const helpers = createHelperScripts({
    path: options.path ?? DEFAULT_PATH,
    toasts: options.toasts === true,
    root,
    production,
  });
  // Polling, offline queue, Undo, load more and drafts, loaded only by pages that use them (decision 0530).
  const appHelpers = createHelpersAsset({ root, production, path: options.path ?? DEFAULT_PATH });
  // The push script, linked only from pages with a listening live component (decision 0424).
  const push = realtime === null ? null : createPushAsset({ root, production, path: options.path ?? DEFAULT_PATH });
  const bunClient = createClientAsset({ root, production, path: options.path ?? DEFAULT_PATH, runtime: runtime.url });
  const client = viteDev ? viteClient(bunClient, options.path ?? DEFAULT_PATH, process.cwd()) : bunClient;
  // The navigation script, linked from every page's `@whippetHead` when `navigation` is on (decision 0311).
  // An SPA build turns smooth navigation on, so moving between its shells never reloads (decision 0508).
  const navigationOptions = navigationConfig(options.navigation ?? (Bun.env[SPA_ENV] === "1" ? true : undefined));
  const navigation =
    navigationOptions === null
      ? null
      : createNavigationAsset({
          root,
          production,
          path: options.path ?? DEFAULT_PATH,
          config: navigationOptions,
          buildId: () => live.buildId,
          // Chunks every page uses when the config says so (decision 0647): each swap reapplies the color mode, and
          // an SPA build's shells may lead to a deep link that needs the shell loader.
          preload: [
            ...(options.colorMode === undefined || options.colorMode === false ? [] : ["colorMode"]),
            ...(Bun.env[SPA_ENV] === "1" ? ["spa"] : []),
          ],
        });
  // Fonts, color mode, Open Graph images and robots.txt (decisions 0460 to 0468); bad options stop startup here.
  const extras = createExtras(options, { root, production, path: options.path ?? DEFAULT_PATH });
  // Component styles and Tailwind for `@whippetHead`, and the stylesheets a build extracted (decision 0152).
  // Streamed pages (decision 0741): on unless `http.stream` is false; a prerendering or SPA build writes them whole.
  const stream =
    options.http?.stream === false || spa || Bun.env.WHIPPET_PRERENDER !== undefined
      ? null
      : streamScript(options.path ?? DEFAULT_PATH);
  const pageStyles = createPageStyles({
    root,
    production,
    path: options.path ?? DEFAULT_PATH,
    ...(options.tailwind === undefined ? {} : { tailwind: options.tailwind }),
    live: async (html) => runtime.stylesheet() + (await runtime.script(html)),
    client: client.script,
    // The navigation script and the public runtime config tag share the per-page head slot (decision 0416).
    // The color mode script and the fonts share the per-page head slot (decision 0460).
    ...engine.headOptions(extras.head(navigation?.head)),
    ...(push === null ? {} : { push: push.script }),
    helpers: helpers.head,
    appHelpers: appHelpers.head,
    tags: headTags(options.head),
    // The script that places streamed content (decision 0741); without it no page streams.
    ...(stream === null ? {} : { stream: stream.tag }),
  });
  // Imported images and fonts under `<path>/assets/` (decisions 0370 and 0371).
  setAssetBase(options.path ?? DEFAULT_PATH);
  const serveAssets = createAssetServer({ root, production, path: options.path ?? DEFAULT_PATH, compress });
  // `content("blog")` in a `@route` load reads the collections of the app that was created last (decision 0163).
  configureContent({ root, content: options.content ?? {}, markdown: options.markdown ?? {}, i18n: i18nOf(options) });

  // The resolved context of each request, so `onError` can render a 404 page with it.
  const contexts = new WeakMap<Request, ResolvedContext>();
  const resolveRequest = async (request: Omit<RequestContext, "session">): Promise<ResolvedContext> => {
    const session = sessions
      ? await openSession(sessions, cookieIO(request.cookie, sessions))
      : disabledSession(loginPath);
    const context = withSession(await resolveContext({ ...request, session }), session);
    attachLive(context, live);
    // Flag overrides are read once before the first request, then refreshed in the background (decision 0548).
    await engine.ready();
    engine.attach(context, live.identity);
    // `ctx.log`: the app's logger with the request id (decision 0584); a context field named `log` wins.
    if (!Object.hasOwn(context, "log")) {
      Object.defineProperty(context, "log", {
        value: engine.log.child({ requestId: requestId(request.request), ...traceFields(request.request) }),
        enumerable: false,
      });
    }
    // `ctx.signal`, made on first read and aborted when the client goes away (decision 0825).
    attachSignal(context, request.request);
    // Who the request is from: the session's user, a remembered device or an API token (decision 0563).
    if (accounts !== null) {
      const address = request.server?.requestIP(request.request)?.address ?? "unknown";
      await accounts.attach(context, request.request, request.cookie, address);
    }
    contexts.set(request.request, context);
    return context;
  };

  const plugin = new Elysia();
  // onRequest is always global in Elysia: it runs before routing, for every request the app receives.
  // With telemetry, the first hook notes when the request arrived, and each hook below that answers records a short
  // span and the duration metric named by what answered (decision 0762); without it, answers pass through as they are.
  const early =
    telemetry === null
      ? (_request: Request, response: Response | null | undefined): Response | undefined => response ?? undefined
      : answeredEarly;
  if (telemetry !== null) {
    plugin.onRequest(({ request }) => {
      requestArrived(request);
    });
  }
  // Headers go first, so the refusals and files answered by the hooks below carry them too.
  // A site that must not be indexed says so on every response, pages and files alike (decision 0468).
  if (extras.robots?.indexable === false) {
    plugin.onRequest(({ set }) => {
      set.headers["x-robots-tag"] = "noindex, nofollow";
    });
  }
  if (Object.keys(extraHeaders).length > 0) {
    plugin.onRequest(({ set }) => void Object.assign(set.headers, extraHeaders));
  }
  // Route rules: redirects, CORS preflights and headers, before anything else answers (decision 0411).
  if (!engine.rules.empty)
    plugin.onRequest(({ request, set }) => early(request, engine.onRequest(request, set.headers), "rule"));
  // Overload protection and readiness (decision 0709).
  const overload = overloadGate(options.http, actionPath);
  // A serverless function never listens, so `onStart` never runs; it is ready once created (decision 0780).
  let started = isServerless(Bun.env);
  let stopping = false;
  const readiness = (): Readiness =>
    stopping || isDraining() ? "draining" : !started ? "starting" : overload?.overloaded() ? "overloaded" : "ready";
  if (options.health === true) {
    const health = healthCheck(actionPath, () => live.buildId, readiness);
    plugin.onRequest(({ request }) => early(request, health(request), "health"));
  }
  // Prometheus metrics, with a bearer token or from the machine itself only (decision 0726).
  if (telemetryOptions?.endpoint === true) {
    const metrics = metricsEndpoint(`${actionPath}/metrics`, telemetryOptions.token);
    plugin.onRequest(
      ({ request, server }) => metrics(request, server?.requestIP(request)?.address ?? null) ?? undefined,
    );
  }
  // An action request is checked by the endpoint itself, which answers in the JSON the browser runtime reads (0850).
  const isAction = (request: Request): boolean =>
    request.method === "POST" && new URL(request.url).pathname === actionPath;
  if (crossSite) {
    plugin.onRequest(({ request }) => (isAction(request) ? undefined : early(request, crossSite(request), "refused")));
  }
  // A form post states its length and stays under `uploads.maxRequestSize`, before Elysia reads it (decision 0453).
  plugin.onRequest(({ request }) => early(request, formPostGuard(request, forms.maxRequestSize), "refused"));
  // A build's prerendered pages (decision 0165), here rather than before the plugin so they carry the security
  // headers, route rules and telemetry of a rendered page (decision 0785).
  const prerendered = production ? claimPrerendered() : null;
  if (prerendered) plugin.onRequest(async ({ request }) => early(request, await prerendered(request), "static"));
  if (serveStatic) plugin.onRequest(async ({ request }) => early(request, await serveStatic(request), "static"));
  // Only a production build has extracted stylesheets to serve.
  if (production) plugin.onRequest(async ({ request }) => early(request, await pageStyles.serve(request), "asset"));
  plugin.onRequest(async ({ request }) => early(request, await serveAssets(request), "asset"));
  plugin.onRequest(async ({ request }) => early(request, await extras.serve(request), "asset"));
  plugin.onRequest(async ({ request }) => {
    const script =
      (await runtime.serve(request)) ??
      (await client.serve(request)) ??
      (await navigation?.serve(request)) ??
      (await push?.serve(request)) ??
      (await appHelpers.serve(request)) ??
      (await helpers.serve(request)) ??
      stream?.serve(request) ??
      null;
    // Answered before routing, so the compression hook below never sees it.
    return early(
      request,
      script === null ? null : compress ? await compressResponse(request, script) : script,
      "script",
    );
  });
  // Maintenance mode (decisions 0585 and 0586): after health, static and prerendered files and scripts, before every
  // route, so `whippet down` answers pages, server routes and actions with a 503.
  const maintenance = maintenanceGate({ store: maintenanceStorage(engine.storage, root), production });
  plugin.onRequest(async ({ request, set, server }) => {
    const page = async (): Promise<string | null> => {
      const entry = table?.maintenance;
      if (entry === undefined) return null;
      // Elysia passes one `set` to every hook of a request; the type before routing only leaves out the cookie
      // field, which parseCookie fills in.
      const full = set as ElysiaContext["set"];
      const cookie = await parseCookie(full, request.headers.get("cookie"));
      const path = new URL(request.url).pathname;
      const headers = Object.fromEntries(request.headers);
      const context = await resolveRequest({ request, cookie, headers, set: full, server, path });
      return renderEntry(entry, {
        params: {},
        query: {},
        context,
        styles: pageStyles.styles,
        path,
        site,
        locale: null,
      });
    };
    return early(request, await maintenance(request, page), "maintenance");
  });
  // Last before routing, so files, scripts and refusals answered above never wait for a place (decision 0709).
  // Elysia reports the end of every response that reached routing; the gate frees what it does not report.
  if (overload !== null) {
    plugin.onRequest(async ({ request }) => early(request, await overload.enter(request), "overload"));
    plugin.onAfterResponse({ as: "global" }, ({ request }) => {
      overload.leave(request);
    });
  }
  // The data layer's scope of a routed request (decisions 0751 and 0754): read-your-writes with replicas, and the N+1
  // check in development. When neither is in use, this is one boolean check.
  plugin.onRequest(({ request }) => {
    enterDataScope(request);
  });
  // The request's span and metrics (decision 0723), after every hook that answers files, scripts and refusals, which
  // record their own (decision 0762). It ends when Elysia reports the response.
  if (telemetry !== null) {
    plugin.onRequest(({ request }) => {
      requestStarted(request);
    });
    plugin.onAfterResponse({ as: "global" }, (context) => {
      requestFinished({
        request: context.request,
        route: context.route,
        set: context.set,
        responseValue: Reflect.get(context, "responseValue"),
        code: Reflect.get(context, "code"),
      });
    });
  }
  // Pages, errors and the app's own responses; the files answered above compress themselves (decision 0252).
  if (compress) {
    plugin.mapResponse({ as: "global" }, ({ request, responseValue }) =>
      responseValue instanceof Response ? compressResponse(request, responseValue) : undefined,
    );
  }
  const app = plugin
    .onError({ as: "global" }, async ({ error, code, request, cookie, headers, set, server, path }) => {
      const answer = await answerError();
      // The status this hook answered with, which the end-of-response hook cannot see (decision 0723).
      if (telemetry !== null && answer instanceof Response) noteStatus(request, answer.status);
      return answer;
      async function answerError(): Promise<Response | undefined> {
        // An abort because the client left is no server error: nothing is logged and nobody reads the answer (0825).
        if (isCancellation(error) && isCancelled(contexts.get(request))) return cancelledResponse();
        // An action request answers in the endpoint's JSON, whatever failed before it ran: the app's context, the
        // session, a hook of the app's own (decision 0850). A thrown `status(...)` is still the app's own answer.
        const actionError =
          isRedirect(error) || isForbidden(error) || isNotFound(error) || isServerFault(errorCode(error, code));
        if (isAction(request) && actionError) {
          const answer = actionFailure(live, error, contexts.get(request));
          // Elysia has set the status from a thrown value's own `status` (a redirect's 303) and would apply it.
          set.status = answer.status;
          return answer;
        }
        if (isRedirect(error)) return redirectResponse(error);
        // Everything under /api answers in JSON once the app has server routes (decision 0213).
        if ((apiTable !== null || blueprints.length > 0) && isApiPath(new URL(request.url).pathname)) {
          return apiError(error, code, { production, log });
        }
        if (isForbidden(error)) return htmlResponse(FORBIDDEN_PAGE, 403);
        if (error instanceof InvalidQuery) return htmlResponse(BAD_REQUEST_PAGE, 400);
        // Elysia's own codes only: a DOMException's numeric `code`, say, is still a server error (decision 0840).
        const kind = errorCode(error, code);
        const unrouted =
          kind === "NOT_FOUND" && table !== null && (request.method === "GET" || request.method === "HEAD");
        // A request that matched no route never reached `resolve`, so its context is built here.
        const contextOf = async (): Promise<ResolvedContext> => {
          const found = contexts.get(request);
          if (found !== undefined) return found;
          // Elysia leaves `cookie` undefined for a request that matched no route, whatever its type says.
          const jar = (cookie as typeof cookie | undefined) ?? (await parseCookie(set, request.headers.get("cookie")));
          return resolveRequest({ request, cookie: jar, headers, set, server, path });
        };
        if (isNotFound(error) || unrouted) {
          const answer = await notFoundResponse(table, request, await contextOf(), pageStyles.styles, i18n, site);
          // The prerender pass skips a page in a language it does not exist in, rather than failing (0922).
          if (isMissingLocale(error) && request.headers.get("x-whippet-prerender") === "1") {
            answer.headers.set(MISSING_LOCALE_HEADER, "1");
          }
          return answer;
        }
        if (!isServerFault(kind)) return;
        // The nearest error.whip answers in development too, with the error's message (decision 0213).
        const localized = i18n === null ? null : localeOfPath(new URL(request.url).pathname, i18n.config, site);
        const pagePath = localized?.path ?? new URL(request.url).pathname;
        const custom = table !== null && errorPageFor(table, pagePath) !== null ? table : null;
        if (!production && custom === null) return;
        // The request id, so the id on the error page finds the request's log records too (decision 0584).
        const id = requestId(request);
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
      }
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
    ({ request, whippet: context }) =>
      inLocale(request, () => inAccounts(context, () => handleAction(request, context, live, actionCrossSite))),
    {
      parse: "none",
    },
  );
  // The push stream (decision 0423), read like the action endpoint so it can stop at its size limit.
  if (realtime !== null) {
    app.post(
      `${actionPath}/events`,
      ({ request, whippet: context, server }) =>
        handleEvents(request, context, {
          live,
          realtime,
          crossSite: actionCrossSite,
          keepOpen: (open) => server?.timeout(open, 0),
        }),
      { parse: "none" },
    );
  }
  // Files for live actions: the JSON action endpoint cannot carry them, so they come here first (decision 0456).
  // Rate limited by `uploads.rateLimit`, else the live hook, with `action: "upload"` (decision 0482).
  const uploadRateLimit = forms.rateLimit ?? live.rateLimit;
  app.post(
    `${actionPath}/upload`,
    ({ request, whippet: context, server }) =>
      handleUpload(request, context, {
        crossSite: actionCrossSite,
        rateLimit: uploadRateLimit,
        address: server?.requestIP(request)?.address ?? null,
      }),
    { parse: "none" },
  );
  for (const entry of table?.pages ?? []) {
    // With i18n, each page is registered once per locale: `/about` and `/de/about` (decision 0291).
    const routes: readonly (readonly [string | null, string])[] =
      i18n === null ? [[null, entry.path]] : localizedRoutes(entry.path, i18n.config);
    for (const [locale, path] of routes) {
      // Async, so Elysia awaits the answer and a thrown redirect or 404 reaches its error hook.
      app.get(path, async ({ whippet: context, params, query, request, set, server }) => {
        const input = {
          request,
          params,
          query,
          context,
          styles: pageStyles.styles,
          middleware: globalMiddleware,
          site,
          // A cached page is stored whole, so it is rendered whole (decision 0741).
          stream: stream !== null && mayStream(request) && !engine.caches(request),
        };
        // Through the route rules' cache when one applies (decision 0413).
        // `fetch` lines run while the page renders; same-origin ones are answered in process (decision 0503).
        const fetchScope = {
          request,
          dispatch: (inner: Request) => (server === null ? app.handle(inner) : Promise.resolve(server.fetch(inner))),
          origins: allowedOrigins,
          apiBase,
          clientOnly: spa || engine.rules.match(new URL(request.url).pathname).render === "client",
          ...fetchLimit,
          // A line stops when the visitor leaves (decision 0825).
          signal: () => context.signal,
          // Outside production a line written against the dev server's own address keeps working.
          ...(siteOrigin === null ? {} : { origin: siteOrigin, requestOrigin: !production }),
        };
        return inAccounts(context, () =>
          engine.answer(request, wroteCookie(set), () =>
            withFetchScope(fetchScope, () =>
              i18n === null || locale === null
                ? answerPage(entry, input)
                : answerLocalizedPage(entry, input, i18n, locale),
            ),
          ),
        );
      });
    }
  }
  // The accounts pages the app does not replace, and their form posts (decision 0566).
  const accountRoutes = accounts?.routes(table, actionCrossSite);
  for (const entry of accountRoutes?.pages ?? []) {
    app.get(entry.path, ({ whippet: context, params, query, request }) =>
      inLocale(request, () =>
        inAccounts(context, () =>
          answerPage(entry, {
            request,
            params,
            query,
            context,
            styles: pageStyles.styles,
            middleware: globalMiddleware,
            site,
          }),
        ),
      ),
    );
  }
  for (const route of accountRoutes?.handlers ?? []) {
    const handle = route.handle;
    if (handle === undefined) continue;
    app.route(
      route.method,
      route.path,
      ({ request, whippet: context, server }) =>
        inLocale(request, () =>
          handle({ request, ctx: context, address: server?.requestIP(request)?.address ?? "unknown" }),
        ),
      { parse: "none" },
    );
  }
  // Under the `prefix` strategy no page lives at `/`; it redirects to a locale.
  if (i18n?.config.strategy === "prefix" && table?.pages.some((entry) => entry.path === "/") === true) {
    app.get("/", ({ request }) => rootResponse(request, i18n));
  }
  // Every method a server route may export is registered, so a missing one is a 405 with `Allow` (decision 0210).
  for (const entry of apiTable?.routes ?? []) {
    // `socket.ts` is a WebSocket route (decision 0426); messages arrive as text and are checked by the route.
    if (isSocketFile(entry.file)) {
      const route = socketRoute(entry.file, {
        crossSite: socketCrossSite,
        maxMessage: realtime?.maxMessage ?? 64 * 1024,
        log,
      });
      app.ws(entry.path, {
        body: t.String(),
        beforeHandle: ({ request, whippet: context, params }) => route.upgrade({ request, ctx: context, params }),
        open: (ws) => route.open(ws, { ctx: ws.data.whippet, params: ws.data.params }),
        message: (ws, message) => route.message(ws, message),
        close: (ws, code, reason) => route.close(ws, code, reason),
      });
      continue;
    }
    // Read at most the route's limit, before Elysia parses (decision 0480).
    const limit = bodyLimit(
      async (request, type) =>
        (await routeMaxBody(entry, request.method)) ??
        (type === "multipart/form-data" || type === "application/x-www-form-urlencoded"
          ? forms.maxRequestSize
          : maxBody),
    );
    for (const method of METHODS) {
      // In the locale of the page that called it (its `Referer`), so middleware and handlers may call `t()`.
      app.route(
        method,
        entry.path,
        ({ whippet: context, params, query, body, request, set }) =>
          body === TOO_LARGE
            ? jsonError(413, "The request body is too large.")
            : inLocale(request, () =>
                engine.answer(request, wroteCookie(set), () =>
                  handleApi(entry, { request, params, query, body, context, middleware: globalMiddleware, warn }),
                ),
              ),
        limit,
      );
    }
  }
  // Blueprint bodies are JSON within `http.maxBody` (decision 0480); the handler checks the type.
  const blueprintLimit = bodyLimit(() => maxBody);
  for (const route of blueprints) {
    app.route(
      route.method,
      route.path,
      ({ whippet: context, params, body, request }) =>
        body === TOO_LARGE
          ? jsonError(413, "The request body is too large.")
          : route.handle({ request, ctx: context, params, body }),
      blueprintLimit,
    );
  }
  for (const path of apiTable === null ? [] : apiFallbacks(apiTable)) {
    for (const method of METHODS) app.route(method, path, () => jsonError(404, "Not found"));
  }
  if (sitemap !== null) app.get("/sitemap.xml", sitemap);
  // A `public/robots.txt` is answered before routes, so the project's own file wins (decision 0468).
  const robots = extras.robots;
  if (robots !== null) app.get("/robots.txt", () => robotsResponse(robots));
  // Scheduled tasks run while the server listens; stopping it waits for running tasks (decisions 0418, 0304).
  app.onStart(() => {
    engine.start();
    started = true;
  });
  app.onStop(async () => {
    stopping = true;
    await engine.stop();
    await telemetry?.stop();
    await realtime?.close();
  });
  return app;
}
