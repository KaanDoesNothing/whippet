/**
 * The dev-server half of the DevTools panel (decisions 0440 to 0444). `whippet dev` hands every request under
 * {@link DEVTOOLS_PREFIX} to {@link createDevtools}, which serves the panel's script and stylesheet, its state (the
 * trace of a page, the routes, recent requests with their timings, build problems) and an endpoint that opens a
 * project file in the editor. Every endpoint answers only the local machine and pages of the dev server itself.
 *
 * Only `src/cli/dev.ts` imports this module, so no production build or `whippet start` contains it.
 */
import { realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { DevProblem } from "../cli/dev-child";
import { DEVTOOLS_DATA_PATH, DEVTOOLS_TOKEN_ENV, DEVTOOLS_TOKEN_HEADER } from "./child";
import { PANEL_STYLE } from "./panel/style";

/** Where the dev server answers the panel; chosen next to `whippet dev`'s own `/__whippet/dev`. */
export const DEVTOOLS_PREFIX = "/__whippet/devtools/";

/** The panel's script, which the reload script imports. */
export const PANEL_SCRIPT_PATH = `${DEVTOOLS_PREFIX}panel.js`;

/** The panel's stylesheet, linked inside its shadow root. */
export const PANEL_STYLE_PATH = `${DEVTOOLS_PREFIX}panel.css`;

/** How many requests the log keeps. */
export const LOG_LIMIT = 100;

const PANEL_ENTRY = fileURLToPath(new URL("./panel/main.ts", import.meta.url));
const NO_STORE = { "cache-control": "no-store" };
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const LOOPBACK_ADDRESSES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/**
 * One request the dev server passed to the app, as the panel's request log shows it.
 *
 * @example
 * ```ts
 * const entry: LoggedRequest = { kind: "action", method: "POST", path: "/_whippet", status: 200, ms: 4.2, at: 0,
 *   timing: "", action: { component: "app/components/Counter", instance: "x1", name: "add" } };
 * ```
 */
export interface LoggedRequest {
  readonly kind: "page" | "action" | "api" | "other";
  readonly method: string;
  readonly path: string;
  readonly status: number;
  /** Milliseconds until the app's response headers arrived, measured by the dev server. */
  readonly ms: number;
  /** The app's `Server-Timing` header, or `""`. */
  readonly timing: string;
  readonly at: number;
  /** For an action of a live component: the component id, its instance and the action's name. */
  readonly action?: { readonly component: string; readonly instance: string; readonly name: string };
  /** For an action: the snapshot the app answered with, once its body has been read. */
  snapshot?: string;
}

/**
 * Options of {@link createDevtools}.
 *
 * @example
 * ```ts
 * const options: DevtoolsOptions = { root, problems: () => null, appPort: () => 51234 };
 * ```
 */
export interface DevtoolsOptions {
  readonly root: string;
  /** The problems of the last build, or `null` while the app runs. */
  readonly problems: () => readonly DevProblem[] | null;
  /** The port of the running app process, or `null`. */
  readonly appPort: () => number | null;
  /** Opens a file in the editor. Defaults to `Bun.openInEditor`, which reads `$VISUAL` or `$EDITOR`. */
  readonly open?: (path: string, line: number) => void;
}

/**
 * The DevTools endpoints of one dev server.
 *
 * @example
 * ```ts
 * const devtools = createDevtools({ root, problems: () => null, appPort: () => port });
 * if (pathname.startsWith(DEVTOOLS_PREFIX)) return devtools.handle(request, server);
 * ```
 */
export interface Devtools {
  /** Environment for the app process: the token it must see before it hands out traces. */
  readonly env: Readonly<Record<string, string>>;
  /** Answers a request under {@link DEVTOOLS_PREFIX}; `server` is the dev server, which knows where it came from. */
  readonly handle: (
    request: Request,
    server: { readonly requestIP: (request: Request) => { readonly address: string } | null },
  ) => Promise<Response>;
  /** Adds a request the dev server passed to the app to the log. */
  readonly observe: (request: Request, body: ArrayBuffer | null, response: Response, ms: number) => void;
  /** The request log, newest last. */
  readonly log: () => readonly LoggedRequest[];
}

const forbidden = (text: string): Response => new Response(text, { status: 403, headers: NO_STORE });

/**
 * Whether a request comes from this machine and, when a browser sends it, from a page of the dev server itself:
 * a loopback address, a local `Host` (which also stops DNS rebinding), and a same-origin `Origin` and
 * `Sec-Fetch-Site` when present. `needOrigin` requires the `Origin` header, for requests that change something.
 *
 * @example
 * ```ts
 * isLocalRequest(request, server.requestIP(request)?.address ?? null, true);
 * ```
 */
export function isLocalRequest(request: Request, address: string | null, needOrigin = false): boolean {
  if (address === null || !LOOPBACK_ADDRESSES.has(address)) return false;
  const host = request.headers.get("host") ?? "";
  const hostname = host.replace(/:\d+$/, "");
  if (!LOOPBACK_HOSTS.has(hostname)) return false;
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin" && site !== "none") return false;
  const origin = request.headers.get("origin");
  if (origin === null) return !needOrigin;
  const scheme = new URL(request.url).protocol;
  return origin === `${scheme}//${host}`;
}

/**
 * The file a panel link names, when it is a file inside the project: a project-relative path, or a component id
 * (`app/components/Card`, `app/pages/index#Row`) that gets `.whip` or `.md`. Links out of the project, through
 * symbolic links included, give `null`.
 *
 * @example
 * ```ts
 * projectFileFor("/repo/site", "app/components/Card"); // "/repo/site/app/components/Card.whip"
 * projectFileFor("/repo/site", "../secrets.txt"); // null
 * ```
 */
export function projectFileFor(root: string, name: string): string | null {
  const base = name.replace(/#.*$/, "");
  if (base === "" || base.includes("\0")) return null;
  let realRoot: string;
  try {
    realRoot = realpathSync(root);
  } catch {
    return null;
  }
  for (const candidate of [base, `${base}.whip`, `${base}.md`]) {
    const path = resolve(root, candidate);
    let real: string;
    try {
      real = realpathSync(path);
      if (!statSync(real).isFile()) continue;
    } catch {
      continue;
    }
    const rel = relative(realRoot, real);
    if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) return null;
    return real;
  }
  return null;
}

function snapshotParts(token: unknown): { component: string; instance: string } | null {
  if (typeof token !== "string") return null;
  const payload = token.slice(0, Math.max(0, token.lastIndexOf(".")));
  try {
    const value: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof value !== "object" || value === null) return null;
    const component: unknown = Reflect.get(value, "c");
    const instance: unknown = Reflect.get(value, "i");
    return typeof component === "string" && typeof instance === "string" ? { component, instance } : null;
  } catch {
    return null;
  }
}

/**
 * Reads the component and action of a live component's action request, from the JSON body the browser runtime
 * sends (`{ snapshot, action, args }`); `null` for any other request. The snapshot is decoded, not verified: the
 * app verifies it, and the log only shows what was asked.
 *
 * @example
 * ```ts
 * actionOf("POST", "application/json", body); // { component: "app/components/Counter", instance: "x1", name: "add" }
 * ```
 */
export function actionOf(
  method: string,
  type: string | null,
  body: ArrayBuffer | null,
): { component: string; instance: string; name: string } | null {
  if (method !== "POST" || body === null || !/^application\/json\b/i.test(type ?? "")) return null;
  let message: unknown;
  try {
    message = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return null;
  }
  if (typeof message !== "object" || message === null) return null;
  const name: unknown = Reflect.get(message, "action");
  const parts = snapshotParts(Reflect.get(message, "snapshot"));
  return typeof name === "string" && parts !== null ? { ...parts, name } : null;
}

function kindOf(request: Request, response: Response, isAction: boolean): LoggedRequest["kind"] {
  if (isAction) return "action";
  const path = new URL(request.url).pathname;
  if (path === "/api" || path.startsWith("/api/")) return "api";
  return /^\s*text\/html\b/i.test(response.headers.get("content-type") ?? "") ? "page" : "other";
}

let panelScript: Promise<string> | null = null;

/**
 * The panel's browser script, bundled once per process from `src/devtools/panel/main.ts`.
 *
 * @example
 * ```ts
 * const code = await panelBundle();
 * ```
 */
export function panelBundle(): Promise<string> {
  panelScript ??= Bun.build({ entrypoints: [PANEL_ENTRY], target: "browser", format: "esm", minify: true }).then(
    async (result) => {
      const output = result.outputs[0];
      if (!result.success || output === undefined) throw new AggregateError(result.logs, "The panel did not build.");
      return output.text();
    },
  );
  return panelScript;
}

/**
 * Creates the DevTools endpoints of one dev server.
 *
 * @example
 * ```ts
 * const devtools = createDevtools({ root, problems: () => problems, appPort: () => current?.port ?? null });
 * ```
 */
export function createDevtools(options: DevtoolsOptions): Devtools {
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64url");
  const requests: LoggedRequest[] = [];
  const open =
    options.open ??
    ((path: string, line: number) => {
      Bun.openInEditor(path, { line });
    });

  const appData = async (trace: string): Promise<unknown> => {
    const port = options.appPort();
    if (port === null) return { trace: null, routes: null };
    try {
      const url = `http://127.0.0.1:${String(port)}${DEVTOOLS_DATA_PATH}?trace=${encodeURIComponent(trace)}`;
      const response = await fetch(url, { headers: { [DEVTOOLS_TOKEN_HEADER]: token } });
      return response.ok ? await response.json() : { trace: null, routes: null };
    } catch {
      // The app process is being replaced; the panel asks again after the reload.
      return { trace: null, routes: null };
    }
  };

  const state = async (url: URL): Promise<Response> => {
    const data = await appData(url.searchParams.get("trace") ?? "");
    const body = {
      root: options.root,
      problems: options.problems() ?? [],
      requests,
      ...(typeof data === "object" && data !== null ? data : {}),
    };
    return Response.json(body, { headers: NO_STORE });
  };

  const openFile = async (request: Request): Promise<Response> => {
    if (!/^application\/json\b/i.test(request.headers.get("content-type") ?? "")) {
      return new Response("Send JSON.", { status: 415, headers: NO_STORE });
    }
    let message: unknown;
    try {
      message = await request.json();
    } catch {
      return new Response("The body is not JSON.", { status: 400, headers: NO_STORE });
    }
    const file: unknown = typeof message === "object" && message !== null ? Reflect.get(message, "file") : undefined;
    const line: unknown = typeof message === "object" && message !== null ? Reflect.get(message, "line") : undefined;
    const path = typeof file === "string" ? projectFileFor(options.root, file) : null;
    if (path === null) return new Response("Not a file of this project.", { status: 404, headers: NO_STORE });
    open(path, typeof line === "number" && Number.isInteger(line) && line > 0 ? line : 1);
    return new Response(null, { status: 204, headers: NO_STORE });
  };

  // The Emails and Flags tabs (decision 0549): actions and HTML views answered by the app process.
  const toApp = async (search: string, init: RequestInit): Promise<Response | null> => {
    const port = options.appPort();
    if (port === null) return null;
    try {
      const url = `http://127.0.0.1:${String(port)}${DEVTOOLS_DATA_PATH}${search}`;
      const headers = new Headers(init.headers);
      headers.set(DEVTOOLS_TOKEN_HEADER, token);
      return await fetch(url, { ...init, headers });
    } catch {
      return null;
    }
  };

  const sectionAction = async (request: Request): Promise<Response> => {
    if (!/^application\/json\b/i.test(request.headers.get("content-type") ?? "")) {
      return new Response("Send JSON.", { status: 415, headers: NO_STORE });
    }
    const answer = await toApp("", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: await request.text(),
    });
    if (answer === null) return new Response("The app is not running.", { status: 503, headers: NO_STORE });
    return new Response(await answer.text(), {
      status: answer.status,
      headers: { "content-type": "application/json", ...NO_STORE },
    });
  };

  const sectionView = async (url: URL): Promise<Response> => {
    const answer = await toApp(url.search, {});
    if (answer === null) return new Response("The app is not running.", { status: 503, headers: NO_STORE });
    // An email preview is the app's HTML: shown in a sandbox without scripts, forms or same-origin access.
    return new Response(await answer.text(), {
      status: answer.status,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy":
          "sandbox; default-src 'none'; img-src * data:; style-src 'unsafe-inline'; font-src * data:",
        ...NO_STORE,
      },
    });
  };

  return {
    env: { [DEVTOOLS_TOKEN_ENV]: token },
    log: () => requests,
    async handle(request, server) {
      const url = new URL(request.url);
      const name = url.pathname.slice(DEVTOOLS_PREFIX.length);
      const changes = request.method !== "GET" && request.method !== "HEAD";
      if (!isLocalRequest(request, server.requestIP(request)?.address ?? null, changes)) {
        return forbidden("The DevTools answer only pages of this dev server on this machine.");
      }
      if (name === "panel.js" && !changes) {
        // A failed build throws, and the dev server answers 500 with the error in the terminal.
        const code = await panelBundle();
        return new Response(code, { headers: { "content-type": "text/javascript; charset=utf-8", ...NO_STORE } });
      }
      if (name === "panel.css" && !changes) {
        return new Response(PANEL_STYLE, { headers: { "content-type": "text/css; charset=utf-8", ...NO_STORE } });
      }
      if (name === "state" && !changes) return state(url);
      if (name === "open" && request.method === "POST") return openFile(request);
      if (name === "act" && request.method === "POST") return sectionAction(request);
      if (name === "view" && !changes && url.searchParams.has("view")) return sectionView(url);
      return new Response("Not found", { status: 404, headers: NO_STORE });
    },
    observe(request, body, response, ms) {
      const action = actionOf(request.method, request.headers.get("content-type"), body);
      const url = new URL(request.url);
      const kind = kindOf(request, response, action !== null);
      // Scripts, styles and images would drown the requests that tell how the app behaves.
      if (kind === "other") return;
      const entry: LoggedRequest = {
        kind,
        method: request.method,
        path: url.pathname + url.search,
        status: response.status,
        ms: Math.round(ms * 100) / 100,
        timing: response.headers.get("server-timing") ?? "",
        at: Date.now(),
        ...(action === null ? {} : { action }),
      };
      requests.push(entry);
      // The panel shows a live component's state after its last action; the browser gets the original body.
      if (action !== null) {
        void response
          .clone()
          .json()
          .then((answer: unknown) => {
            const next: unknown =
              typeof answer === "object" && answer !== null ? Reflect.get(answer, "snapshot") : null;
            if (typeof next === "string") entry.snapshot = next;
          })
          .catch(() => {
            // Not JSON (an error page): the log keeps the status only.
          });
      }
      if (requests.length > LOG_LIMIT) requests.splice(0, requests.length - LOG_LIMIT);
    },
  };
}
