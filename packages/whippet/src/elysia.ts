/**
 * The Elysia plugin, published as `whippet-lang/elysia`.
 *
 * Milestone 1 provides `whippet` (the resolved context) and `render` in every route, turns a thrown
 * `redirect()` into a 303, and hides error details in production. The snapshot and action endpoint at
 * `path` arrives in milestone 3 (decision 0032).
 */
import { Elysia, type Context as ElysiaContext } from "elysia";
import { isRedirect, type Component, type Context } from "./index";
import { htmlResponse, renderPage } from "./server/render";

/**
 * The parts of Elysia's request context that the `context` option receives.
 *
 * @example
 * ```ts
 * const context = ({ cookie }: RequestContext) => ({ user: currentUser(cookie.session?.value as string | undefined) });
 * ```
 */
export type RequestContext = Pick<ElysiaContext, "request" | "cookie" | "headers" | "set" | "server" | "path">;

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
  /** Names who a snapshot belongs to, so it cannot be replayed from another account. Used from milestone 3. */
  readonly identity: (ctx: Context) => string;
}

/**
 * Options of {@link whippet}. `context` and `identity` are required as soon as the application gives
 * {@link Context} a required field, and optional while it has none (decision 0030).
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
export type WhippetOptions = BaseOptions & (object extends Context ? Partial<ContextOptions> : ContextOptions);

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

/** Snapshot keys are HMAC-SHA-256 keys; fewer than 32 bytes is weaker than the hash itself. */
const MIN_SECRET_BYTES = 32;
const DEFAULT_PATH = "/_whippet";

function checkSecret(secret: string | readonly string[]): readonly string[] {
  const keys: readonly unknown[] = typeof secret === "string" ? [secret] : secret;
  if (keys.length === 0) throw new Error("whippet({ secret }): give at least one key.");
  return keys.map((key, index) => {
    const label = typeof secret === "string" ? "secret" : `secret[${index.toString()}]`;
    if (typeof key !== "string") throw new TypeError(`whippet({ secret }): ${label} must be a string.`);
    const bytes = new TextEncoder().encode(key).byteLength;
    if (bytes < MIN_SECRET_BYTES) {
      throw new Error(
        `whippet({ secret }): ${label} is ${bytes.toString()} bytes; use at least ${MIN_SECRET_BYTES.toString()}, ` +
          `for example the output of \`openssl rand -hex 32\`.`,
      );
    }
    return key;
  });
}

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
 * Creates the Whippet plugin for Elysia. Adds `whippet` (the resolved {@link Context}) and `render` to every
 * route of the app that uses it. Throws at startup when a secret is shorter than 32 bytes.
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
  // Keys and path are unused until snapshots exist (milestone 3), but bad values must stop startup today.
  checkSecret(options.secret);
  checkPath(options.path ?? DEFAULT_PATH);
  const production = options.production ?? Bun.env.NODE_ENV === "production";
  const log = options.log ?? logError;
  const resolveContext = contextOption(options);

  return new Elysia()
    .onError({ as: "global" }, ({ error, code }) => {
      if (isRedirect(error)) {
        return new Response(null, { status: error.status, headers: { location: error.location } });
      }
      if (!production || !isServerFault(code)) return;
      const id = crypto.randomUUID();
      log(error, id);
      return htmlResponse(errorPage(id), 500);
    })
    .resolve({ as: "global" }, async (request) => {
      const context = await resolveContext(request);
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
      return { whippet: context, render };
    });
}
