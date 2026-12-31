/**
 * The runtime of the Vercel function that `whippet build --preset vercel` writes (decision 0780). The function's
 * `server.js` is the usual server bundle with this module as its entry instead of `serveBuilt`: it creates the same
 * production app but never listens, and exports `{ fetch }`, the Web handler Vercel's launcher calls with each
 * request. Responses are returned as the app makes them, so streamed pages stay streamed.
 *
 * Three things differ from a listening server:
 * - The client's address comes from `x-real-ip`, which Vercel's proxy sets, since there is no socket to ask. Rate
 *   limits and accounts read it through `server.requestIP` as usual.
 * - `GET /_whippet/cron/<n>` runs the scheduled tasks of the n-th `scheduledTasks` expression, for Vercel Cron Jobs.
 *   It answers only requests with `Authorization: Bearer <CRON_SECRET>`, the header Vercel sends.
 * - A response the app marks `immutable` also gets `Vercel-CDN-Cache-Control`, so Vercel's CDN keeps hashed files the
 *   function serves (the browser runtime, font stylesheets) instead of calling the function for each.
 */
import { timingSafeEqual } from "node:crypto";
import type { AnyElysia } from "elysia";
import { logger } from "../../log/index";
import { runScheduled } from "../../tasks/scheduler";
import { SERVERLESS_ENV } from "../../serverless";
import { defaultFramework, type Framework } from "../framework";
import { prerenderMode } from "../prerender";
import { createBuiltApp, listenOptions, serveBuilt, type BuiltApp } from "../serve-built";
import { CRON_PATH } from "./crons";

/**
 * Options of {@link vercelFetch}.
 *
 * @example
 * ```ts
 * const options: VercelFetchOptions = { tasks: { 0: ["cleanup"] } };
 * ```
 */
export interface VercelFetchOptions {
  /** The tasks each `/_whippet/cron/<n>` runs, from `vercelSchedule`. */
  readonly tasks: Readonly<Record<string, readonly string[]>>;
  /** Where `CRON_SECRET` is read, on each request. Defaults to `Bun.env`. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Runs one scheduled time of a task; tests replace it. Defaults to the scheduler's `runScheduled`. */
  readonly run?: (name: string, at: Date) => Promise<"ran" | "skipped">;
  readonly now?: () => Date;
}

/**
 * The function's Web handler.
 *
 * @example
 * ```ts
 * const handler: VercelHandler = { fetch: (request) => app.handle(request) };
 * ```
 */
export interface VercelHandler {
  fetch(request: Request): Promise<Response>;
}

/**
 * The client's address as Vercel's proxy reports it: `x-real-ip`, else the first `x-forwarded-for` entry. Vercel
 * sets both itself, so a visitor cannot choose them.
 *
 * @example
 * ```ts
 * clientAddress(new Request("https://x/", { headers: { "x-real-ip": "203.0.113.7" } })); // "203.0.113.7"
 * ```
 */
export function clientAddress(request: Request): string | null {
  const real = request.headers.get("x-real-ip")?.trim();
  if (real !== undefined && real !== "") return real;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded === undefined || forwarded === "" ? null : forwarded;
}

function sameSecret(given: string, secret: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

/** Answers a Vercel Cron request: checks the secret, then runs each task of that expression for this minute. */
async function cronResponse(request: Request, index: string, options: VercelFetchOptions): Promise<Response> {
  const names = Object.hasOwn(options.tasks, index) ? options.tasks[index] : undefined;
  if (names === undefined) return json(404, { error: "Not found" });
  if (request.method !== "GET") return json(405, { error: "Method not allowed" });
  const secret = (options.env ?? Bun.env).CRON_SECRET ?? "";
  // Without a secret nobody may start tasks: an open endpoint would let anyone run them at will.
  if (secret === "" || !sameSecret(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) {
    return json(401, { error: "Unauthorized" });
  }
  const at = (options.now ?? (() => new Date()))();
  // The scheduled minute, so two deliveries of one run take the same lock (decision 0704).
  at.setUTCSeconds(0, 0);
  const run = options.run ?? ((name: string, time: Date) => runScheduled(name, time));
  const results = await Promise.allSettled(names.map((name) => run(name, at)));
  const report = Object.fromEntries(
    names.map((name, i) => {
      const result = results[i];
      return [name, result?.status === "fulfilled" ? result.value : "failed"];
    }),
  );
  for (const [i, result] of results.entries()) {
    // Logged as the scheduler logs a failed run.
    if (result.status === "rejected") logger().error("task failed", { task: names[i] ?? "?", error: result.reason });
  }
  // A failure is a 500, so Vercel's cron log shows it.
  return json(results.some((result) => result.status === "rejected") ? 500 : 200, { tasks: report });
}

/** Lets Vercel's CDN keep a response the app marks immutable; other responses are returned as they are. */
function withCdnCaching(response: Response): Response {
  const control = response.headers.get("cache-control") ?? "";
  if (!/\bimmutable\b/.test(control) || /\b(?:private|no-store)\b/.test(control)) return response;
  const headers = new Headers(response.headers);
  headers.set("vercel-cdn-cache-control", control);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/**
 * Adapts the app to Vercel: its `server.requestIP` reads Vercel's headers, cron requests run tasks, and immutable
 * responses are kept by the CDN.
 *
 * @example
 * ```ts
 * export default { fetch: vercelFetch(app, { tasks: {} }) };
 * ```
 */
export function vercelFetch(app: AnyElysia, options: VercelFetchOptions): (request: Request) => Promise<Response> {
  // Elysia hands `app.server` to every handler and hook as `server`; a function has no Bun server to give, so this
  // stands in for the one method Whippet calls on it.
  const server = {
    requestIP(request: Request) {
      const address = clientAddress(request);
      return address === null ? null : { address, family: address.includes(":") ? "IPv6" : "IPv4", port: 0 };
    },
  };
  Object.defineProperty(app, "server", { value: server, configurable: true, writable: true });
  return async (request) => {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith(CRON_PATH)) return cronResponse(request, pathname.slice(CRON_PATH.length), options);
    return withCdnCaching(await app.handle(request));
  };
}

/**
 * Entry of the function's server bundle: creates the production app without listening and returns its handler.
 * While `whippet build` prerenders, it serves the bundle as `serveBuilt` does. Run directly (`bun server.js`), it
 * also serves the handler on `PORT`, to try the function locally.
 *
 * @example
 * ```ts
 * export default await serveVercel({ root: import.meta.dir, main: import.meta.main, modules }, { tasks: {} });
 * ```
 */
export async function serveVercel<Config>(
  bundle: BuiltApp,
  options: VercelFetchOptions,
  framework?: Framework<Config>,
): Promise<VercelHandler> {
  if (prerenderMode(Bun.env) !== null) {
    // Prerenders and exits the process.
    const app = framework === undefined ? await serveBuilt(bundle) : await serveBuilt(bundle, framework);
    return { fetch: (request) => app.handle(request) };
  }
  Bun.env[SERVERLESS_ENV] = "1";
  // Where `whippet-lang/db` finds the migrations the build copied (decision 0483).
  Bun.env.WHIPPET_BUILT_ROOT = bundle.root;
  const app =
    framework === undefined ? await createBuiltApp(bundle, defaultFramework) : await createBuiltApp(bundle, framework);
  const handler: VercelHandler = { fetch: vercelFetch(app, options) };
  if (bundle.main === true) serveLocally(handler, process.env);
  return handler;
}

/**
 * Serves the function's handler on `PORT` and `HOST`, as `bun server.js` does to try the function locally.
 *
 * @example
 * ```ts
 * const server = serveLocally(handler, { PORT: "3000" });
 * ```
 */
export function serveLocally(
  handler: VercelHandler,
  env: Readonly<Record<string, string | undefined>>,
): Bun.Server<undefined> {
  const server = Bun.serve({ ...listenOptions(env), fetch: (request) => handler.fetch(request) });
  console.log(`whippet: Vercel function listening on ${server.url.href}`);
  return server;
}
