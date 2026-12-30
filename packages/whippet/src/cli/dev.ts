/**
 * `whippet dev`: serves the project on one port that never changes, runs the app in a child process that is
 * replaced after every change (decision 0120), adds a reload script to HTML pages, and shows an error overlay
 * instead of the app while the project does not compile.
 *
 * Requests go through a small proxy in this process. It keeps the browser's connection (and the reload event
 * stream) open across restarts, keeps serving the previous app until the new one is ready, and is the one
 * place that touches responses, so the app itself runs exactly as in production apart from `dev: true`.
 */
import type { Server, Subprocess } from "bun";
import { fileURLToPath } from "node:url";
import type { ChildMessage, DevProblem } from "./dev-child";
import { DEV_EVENTS_PATH, DEV_SCRIPT, DEV_SCRIPT_PATH, injectDevScript, isHtmlResponse } from "./dev-client";
import { overlayPage } from "./overlay";
import { watchProject } from "./watch";

const CHILD_ENTRY = fileURLToPath(new URL("./dev-child.ts", import.meta.url));

/**
 * Options of {@link startDev}.
 *
 * @example
 * ```ts
 * const options: DevOptions = { root: process.cwd(), port: 3000, log: console.log };
 * ```
 */
export interface DevOptions {
  /** The project folder. */
  readonly root: string;
  /** Port to listen on; `0` picks a free one (tests). */
  readonly port: number;
  /** Host name to listen on. Defaults to `localhost`. */
  readonly hostname?: string;
  /** Module exporting `loadConfig` and `createApp` instead of the framework core; used by tests. */
  readonly framework?: string;
  /** Milliseconds to wait for more changes before rebuilding. Defaults to 80. */
  readonly delay?: number;
  /** Receives status lines. */
  readonly log: (text: string) => void;
}

/**
 * A running dev server.
 *
 * @example
 * ```ts
 * const dev = await startDev({ root, port: 0, log: () => {} });
 * await fetch(dev.url);
 * await dev.close();
 * ```
 */
export interface DevServer {
  /** Where the project is served, for example `http://localhost:3000/`. */
  readonly url: string;
  /** Rebuilds now, as if a file had changed, and resolves once the new app or the overlay is in place. */
  readonly rebuild: () => Promise<void>;
  /** Stops watching, stops the app and closes every open connection. */
  readonly close: () => Promise<void>;
}

interface Child {
  readonly process: Subprocess;
  port: number | null;
}

type Outcome =
  { readonly ready: true; readonly port: number } | { readonly ready: false; readonly problems: readonly DevProblem[] };

const NO_STORE = { "cache-control": "no-store" };
const HTML = { "content-type": "text/html; charset=utf-8", ...NO_STORE };

/** Navigations get the overlay; scripts, styles and images keep coming from the last app that started. */
function isNavigation(request: Request): boolean {
  if (request.method !== "GET") return false;
  const dest = request.headers.get("sec-fetch-dest");
  if (dest !== null) return dest === "document";
  return (request.headers.get("accept") ?? "").includes("text/html");
}

/**
 * Starts `whippet dev` for the project at `options.root` and resolves once the first build is done (the app or
 * the overlay is being served).
 *
 * @example
 * ```ts
 * const dev = await startDev({ root: process.cwd(), port: 3000, log: console.log });
 * process.on("SIGINT", () => void dev.close());
 * ```
 */
export async function startDev(options: DevOptions): Promise<DevServer> {
  const { root } = options;
  const streams = new Set<ReadableStreamDefaultController<string>>();
  let build = 0;
  let current: Child | null = null;
  let problems: readonly DevProblem[] | null = null;
  let closed = false;

  const broadcast = (event: string, data: string): void => {
    for (const stream of streams) {
      try {
        stream.enqueue(`event: ${event}\ndata: ${data}\n\n`);
      } catch {
        // The page went away and its stream closed before `cancel` ran.
        streams.delete(stream);
      }
    }
  };

  const spawnChild = (): { child: Child; outcome: Promise<Outcome> } => {
    const { promise, resolve } = Promise.withResolvers<Outcome>();
    const args = [process.execPath, CHILD_ENTRY, "--root", root];
    if (options.framework !== undefined) args.push("--framework", options.framework);
    const proc = Bun.spawn(args, {
      cwd: root,
      env: { ...Bun.env, NODE_ENV: "development" },
      stdio: ["ignore", "inherit", "inherit"],
      ipc(message: ChildMessage) {
        resolve(
          message.type === "ready" ? { ready: true, port: message.port } : { ready: false, problems: message.problems },
        );
      },
    });
    const child: Child = { process: proc, port: null };
    void proc.exited.then((code) => {
      const text = `The server process exited with code ${String(code)} before it was ready. Its output is in the terminal.`;
      resolve({ ready: false, problems: [{ title: "The server stopped", text }] });
      // A crash of the running app (not one we stopped) shows the overlay until the next change.
      if (current === child && !closed) {
        current = null;
        problems = [{ title: "The server stopped", text: `The server process exited with code ${String(code)}.` }];
        options.log(`whippet dev: the server stopped (exit code ${String(code)}); waiting for changes.`);
        build += 1;
        broadcast("reload", String(build));
      }
    });
    return { child, outcome: promise };
  };

  const rebuild = async (): Promise<void> => {
    const { child, outcome } = spawnChild();
    const result = await outcome;
    if (closed) {
      child.process.kill();
      return;
    }
    if (result.ready) {
      child.port = result.port;
      const previous = current;
      current = child;
      problems = null;
      previous?.process.kill();
      options.log(`whippet dev: ready.`);
    } else {
      child.process.kill();
      problems = result.problems;
      options.log(`whippet dev: ${problems.map((p) => p.title).join(", ")} failed; showing the error page.`);
      for (const problem of problems) options.log(problem.text);
    }
    build += 1;
    broadcast("reload", String(build));
  };

  const events = (request: Request, server: Server<undefined>): Response => {
    // An event stream is idle most of the time; Bun would otherwise close it after 10 seconds.
    server.timeout(request, 0);
    let mine: ReadableStreamDefaultController<string> | undefined;
    const body = new ReadableStream<string>({
      start(controller) {
        mine = controller;
        streams.add(controller);
        controller.enqueue(`retry: 300\nevent: hello\ndata: ${String(build)}\n\n`);
      },
      cancel() {
        if (mine !== undefined) streams.delete(mine);
      },
    });
    return new Response(body, { headers: { "content-type": "text/event-stream", ...NO_STORE } });
  };

  const proxy = async (request: Request, port: number): Promise<Response> => {
    const url = new URL(request.url);
    const headers = new Headers(request.headers);
    // The app answers uncompressed, so pages can be rewritten; `Host` is kept so URLs and origin checks match.
    headers.delete("accept-encoding");
    const hasBody = request.method !== "GET" && request.method !== "HEAD";
    let response: Response;
    try {
      response = await fetch(`http://127.0.0.1:${String(port)}${url.pathname}${url.search}`, {
        method: request.method,
        headers,
        redirect: "manual",
        ...(hasBody ? { body: await request.arrayBuffer() } : {}),
      });
    } catch (error) {
      // The app process died between two requests; its exit handler shows the overlay from the next request on.
      const problem = { title: "The app did not answer", text: String(error) };
      return new Response(overlayPage([problem]), { status: 502, headers: HTML });
    }
    if (!isHtmlResponse(response, request.method)) return response;
    const out = new Headers(response.headers);
    out.delete("content-length");
    return new Response(injectDevScript(await response.text()), { status: response.status, headers: out });
  };

  const first = rebuild();
  const server = Bun.serve({
    port: options.port,
    hostname: options.hostname ?? "localhost",
    async fetch(request, srv) {
      const { pathname } = new URL(request.url);
      if (pathname === DEV_SCRIPT_PATH) {
        return new Response(DEV_SCRIPT, { headers: { "content-type": "text/javascript; charset=utf-8", ...NO_STORE } });
      }
      if (pathname === DEV_EVENTS_PATH) return events(request, srv);
      await first;
      const port = current?.port ?? null;
      if (problems !== null && (port === null || isNavigation(request))) {
        return new Response(overlayPage(problems), { status: 500, headers: HTML });
      }
      // Unreachable: without a running app `problems` is always set. Kept so the type checker knows `port`.
      if (port === null) return new Response("The app is not running.", { status: 503 });
      return proxy(request, port);
    },
  });

  // One build at a time; changes during a build cause one more build after it, not one per change.
  let queue = first;
  let queued = false;
  const schedule = (): Promise<void> => {
    if (!queued) {
      queued = true;
      queue = queue.then(() => {
        queued = false;
        return rebuild();
      });
    }
    return queue;
  };
  const stopWatching = watchProject(root, () => void schedule(), options.delay);
  await first;
  const url = server.url.href;
  options.log(`whippet dev: serving ${root} at ${url}`);

  return {
    url,
    rebuild: schedule,
    async close() {
      closed = true;
      stopWatching();
      for (const stream of streams) stream.close();
      streams.clear();
      await server.stop(true);
      current?.process.kill();
      await current?.process.exited;
    },
  };
}
