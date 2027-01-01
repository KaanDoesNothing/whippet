/**
 * `createTestApp`, `signIn` and `callAction` (decisions 0442 and 0443): the whole app in memory, the way `whippet
 * dev` builds it, with a cookie jar so a test is one visitor across requests, and helpers that sign the visitor in
 * and call actions of live components through the real endpoint with the snapshot a real page carries.
 */
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createApp, type WhippetApp } from "../app";
import { applyServer, serverEntry } from "../cli/project";
import { loadConfig, type WhippetConfig } from "../config";
import { layerServerEntry, withOverrides } from "../modules/project";
import type { Session } from "../index";
import { queryHtml, type QueryableHtml } from "./query";
import { TEST_SECRET } from "./render";

/** `app` with the project's `app/server.ts` (or a layer's) applied, as `whippet dev` applies it (decision 0914). */
async function withServerFile(app: WhippetApp, root: string, config: WhippetConfig): Promise<WhippetApp> {
  const entry = serverEntry(root) ?? layerServerEntry(config);
  if (entry === null) return app;
  // app/server.ts returns the app it received with routes added (applyServer checks that it is an Elysia app).
  return (await applyServer(app, await import(pathToFileURL(entry).href), "app/server.ts")) as WhippetApp;
}

/**
 * The route a test app adds so {@link signIn} can write a real session cookie. Only test apps have it.
 *
 * @example
 * ```ts
 * // signIn(app, user) posts to TEST_SESSION_PATH ("/__whippet/test/session") and keeps the cookie.
 * const url = `http://localhost${TEST_SESSION_PATH}`;
 * ```
 */
export const TEST_SESSION_PATH = "/__whippet/test/session";

/**
 * Cookies of one test visitor.
 *
 * @example
 * ```ts
 * app.cookies.get("whippet_session"); // the session cookie's value, or null
 * app.cookies.clear(); // a new visitor
 * ```
 */
export interface CookieJar {
  readonly get: (name: string) => string | null;
  readonly set: (name: string, value: string) => void;
  readonly delete: (name: string) => void;
  readonly clear: () => void;
  /** The `Cookie` header for the next request, or `""`. */
  readonly header: () => string;
  /** Stores the cookies a response sets, and drops the ones it expires. */
  readonly store: (response: Response) => void;
}

/**
 * Creates an empty cookie jar.
 *
 * @example
 * ```ts
 * const jar = createCookieJar();
 * jar.store(response);
 * ```
 */
export function createCookieJar(): CookieJar {
  const cookies = new Map<string, string>();
  return {
    get: (name) => cookies.get(name) ?? null,
    set: (name, value) => void cookies.set(name, value),
    delete: (name) => void cookies.delete(name),
    clear: () => {
      cookies.clear();
    },
    header: () => [...cookies].map(([name, value]) => `${name}=${value}`).join("; "),
    store(response) {
      for (const line of response.headers.getSetCookie()) {
        const [pair = "", ...attributes] = line.split(";");
        const equals = pair.indexOf("=");
        if (equals < 1) continue;
        const name = pair.slice(0, equals).trim();
        const value = pair.slice(equals + 1).trim();
        const expired = attributes.some((attribute) => {
          const [key = "", setting = ""] = attribute.split("=").map((part) => part.trim());
          if (/^max-age$/i.test(key)) return Number(setting) <= 0;
          if (/^expires$/i.test(key)) return Date.parse(setting) <= Date.now();
          return false;
        });
        if (expired || value === "") cookies.delete(name);
        else cookies.set(name, value);
      }
    },
  };
}

/**
 * Options of {@link createTestApp}.
 *
 * @example
 * ```ts
 * const options: TestAppOptions = { root: join(import.meta.dir, ".."), config: { navigation: false } };
 * ```
 */
export interface TestAppOptions {
  /** The project folder, with `whippet.config.ts` and `app/`. */
  readonly root: string;
  /** Options merged over the project's config, for example another `secret` or `session` store. */
  readonly config?: Partial<WhippetConfig>;
  /** The origin requests are sent to. Defaults to `http://localhost`. */
  readonly origin?: string;
}

/**
 * An app under test.
 *
 * @example
 * ```ts
 * const app = await createTestApp({ root });
 * const response = await app.fetch("/login");
 * ```
 */
export interface TestApp {
  /** The Elysia app, as `whippet dev` builds it. */
  readonly app: WhippetApp;
  /** The project's config with the test's overrides. */
  readonly config: WhippetConfig;
  /** The origin requests go to, for example `http://localhost`. */
  readonly origin: string;
  /** The visitor's cookies, kept by {@link TestApp.fetch}. */
  readonly cookies: CookieJar;
  /** Answers a request as it is, without cookies from the jar: `app.handle(new Request(...))`. */
  readonly handle: (request: Request) => Promise<Response>;
  /**
   * Answers a request as the visitor: sends the jar's cookies, stores the ones the response sets, and adds the
   * app's `Origin` to `POST`, `PUT`, `PATCH` and `DELETE` requests, as a browser on the page would.
   */
  readonly fetch: (path: string | Request, init?: RequestInit) => Promise<Response>;
  /** Fetches a page as the visitor and returns its HTML with the query API; throws unless the status is 2xx. */
  readonly page: (path: string) => Promise<QueryableHtml & { readonly status: number }>;
}

const UNSAFE = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Builds the app of a project in memory, for `app.handle(new Request(...))` and for a visitor with cookies. It
 * loads `whippet.config.ts` like `whippet dev`, in development mode, and sets `WHIPPET_SECRET` to a test secret
 * when the environment has none. Needs the `.whip` loader: run `bun test` with the preload.
 *
 * @example
 * ```ts
 * import { createTestApp } from "whippet-lang/test";
 *
 * const app = await createTestApp({ root: join(import.meta.dir, "..") });
 * const response = await app.fetch("/login");
 * expect(response.status).toBe(200);
 * ```
 */
export async function createTestApp(options: TestAppOptions): Promise<TestApp> {
  const root = resolve(options.root);
  Bun.env.WHIPPET_SECRET ??= TEST_SECRET;
  const loaded = await loadConfig(root);
  // A config that read `WHIPPET_SECRET` when an earlier test of the run imported it, before the variable was set,
  // holds an empty secret for the rest of the run (the module is cached): it gets the test secret too (0926).
  const secret = loaded.secret === "" ? { secret: Bun.env.WHIPPET_SECRET || TEST_SECRET } : {};
  // The overrides are options of the same plugin; together they are still one valid config. The merge keeps the
  // project's modules, whose plugins a plain spread dropped (decision 0914).
  const config = withOverrides(loaded, { ...secret, ...options.config });
  const app = await withServerFile(await createApp(config, { root, dev: true }), root, config);
  // Writes the session the way the app does, so its cookie is real (see signIn). Only test apps have this route.
  app.post(TEST_SESSION_PATH, async ({ session, body }) => {
    if (body === null) await session.clear();
    // `signIn` sends the session data as JSON; its shape is the app's own `Session`.
    else await session.set(body as Session);
    return new Response(null, { status: 204 });
  });
  const origin = options.origin ?? "http://localhost";
  const cookies = createCookieJar();
  const handle = (request: Request): Promise<Response> => app.handle(request);
  const visit = async (path: string | Request, init?: RequestInit): Promise<Response> => {
    const request = typeof path === "string" ? new Request(new URL(path, origin), init) : new Request(path, init);
    const cookie = cookies.header();
    if (cookie !== "" && !request.headers.has("cookie")) request.headers.set("cookie", cookie);
    if (UNSAFE.has(request.method) && !request.headers.has("origin")) request.headers.set("origin", origin);
    const response = await handle(request);
    cookies.store(response);
    return response;
  };
  return {
    app,
    config,
    origin,
    cookies,
    handle,
    fetch: visit,
    async page(path) {
      const response = await visit(path);
      const html = await response.text();
      if (!response.ok) throw new Error(`GET ${path} answered ${String(response.status)}:\n${html}`);
      return { ...queryHtml(html), status: response.status };
    },
  };
}

/**
 * Signs the test visitor in: writes `session` through the app's own session store and keeps the cookie, so the
 * next requests and actions are the signed-in visitor's. Needs sessions on (`session: {}` in the config).
 *
 * @example
 * ```ts
 * await signIn(app, { userId: 1 });
 * expect((await app.fetch("/admin")).status).toBe(200);
 * ```
 */
export async function signIn(app: TestApp, session: Session): Promise<void> {
  const response = await app.fetch(TEST_SESSION_PATH, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(session),
  });
  if (response.status !== 204) {
    throw new Error(`signIn: the app answered ${String(response.status)}: ${await response.text()}`);
  }
}

/**
 * Signs the test visitor out: clears the session through the app and drops every cookie.
 *
 * @example
 * ```ts
 * await signOut(app);
 * ```
 */
export async function signOut(app: TestApp): Promise<void> {
  await app.fetch(TEST_SESSION_PATH, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "null",
  });
  app.cookies.clear();
}
