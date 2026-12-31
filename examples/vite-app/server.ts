/**
 * The app's server (decision 0475): an Elysia app that renders pages with the entry in `src/entry-server.ts`.
 *
 * - Development (`bun run dev`): Vite runs in middleware mode in front of the app, serves the browser code with hot
 *   updates, and loads the server entry through its SSR module runner, so an edited template shows on the next
 *   request. A failed render shows in Vite's error overlay.
 * - Production (`bun run build`, then `bun run start`): the built client files and the built server entry, no Vite.
 */
import { Elysia } from "elysia";
import { readFile } from "node:fs/promises";
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { RenderResult } from "whippet-lang/vite";

type RenderRoute = (pathname: string) => Promise<RenderResult & { status: number }>;

/** A running server. */
export interface Started {
  readonly url: string;
  readonly stop: () => Promise<void>;
}

const root = import.meta.dir;

const page = (template: string, rendered: RenderResult & { status: number }): Response =>
  new Response(
    template.replace("<!--app-head-->", () => rendered.head).replace("<!--app-html-->", () => rendered.html),
    {
      status: rendered.status,
      headers: { "content-type": "text/html; charset=utf-8" },
    },
  );

/** The Elysia app, given how to load the template and the server entry for each request. */
function createApp(
  template: (pathname: string) => Promise<string>,
  entry: () => Promise<RenderRoute>,
  onError: (error: unknown) => Response,
) {
  return new Elysia().get("*", async ({ request }) => {
    const { pathname } = new URL(request.url);
    try {
      const renderRoute = await entry();
      return page(await template(pathname), await renderRoute(pathname));
    } catch (error) {
      return onError(error);
    }
  });
}

function isRenderRoute(value: unknown): value is RenderRoute {
  return typeof value === "function";
}

function renderRouteOf(module: unknown): RenderRoute {
  const value: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "renderRoute") : null;
  if (!isRenderRoute(value)) throw new TypeError("The server entry must export renderRoute(pathname).");
  return value;
}

/** Answers a Node request with the app's `fetch`, for the development server where Vite's middleware runs. */
async function respond(
  app: { handle: (request: Request) => Promise<Response> },
  req: IncomingMessage,
  res: ServerResponse,
) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (typeof value === "string") headers.set(name, value);
  }
  const method = req.method ?? "GET";
  const body = method === "GET" || method === "HEAD" ? null : Readable.toWeb(req);
  // A Node stream as a fetch body; its web stream type differs only in its chunk type.
  const init = { method, headers, body: body as ReadableStream<Uint8Array> | null, duplex: "half" } as RequestInit;
  const response = await app.handle(new Request(`http://${req.headers.host ?? "localhost"}${req.url ?? "/"}`, init));
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}

async function startDev(port: number): Promise<Started> {
  const { createServer, isRunnableDevEnvironment } = await import("vite");
  const { overlayPage } = await import("whippet-lang/vite");
  const http = createHttpServer();
  const vite = await createServer({
    root,
    appType: "custom",
    server: { middlewareMode: true, ws: { server: http } },
  });
  const ssr = vite.environments.ssr;
  if (!isRunnableDevEnvironment(ssr)) throw new Error("Vite has no runnable SSR environment.");
  const app = createApp(
    async (pathname) => vite.transformIndexHtml(pathname, await readFile(join(root, "index.html"), "utf8")),
    async () => renderRouteOf(await ssr.runner.import("/src/entry-server.ts")),
    (error) =>
      new Response(overlayPage(error), { status: 500, headers: { "content-type": "text/html; charset=utf-8" } }),
  );
  http.on("request", (req: IncomingMessage, res: ServerResponse) => {
    vite.middlewares(req, res, () => {
      respond(app, req, res).catch((error: unknown) => {
        res.statusCode = 500;
        res.end(String(error));
      });
    });
  });
  await new Promise<void>((done) => http.listen(port, done));
  const { port: actual } = http.address() as AddressInfo; // A listening TCP server always has an AddressInfo.
  return {
    url: `http://localhost:${String(actual)}`,
    stop: async () => {
      await vite.close();
      await new Promise<void>((done) => {
        http.close(() => {
          done();
        });
      });
    },
  };
}

const ASSET = /^\/assets\/[\w.-]+$/;

async function startProduction(port: number): Promise<Started> {
  const client = join(root, "dist", "client");
  const template = await readFile(join(client, "index.html"), "utf8");
  const entry = renderRouteOf(await import(join(root, "dist", "server", "entry-server.js")));
  const app = new Elysia()
    // Only the hashed files Vite wrote, so nothing else on disk is ever served.
    .get("/assets/*", async ({ request, status }) => {
      const { pathname } = new URL(request.url);
      const file = Bun.file(join(client, pathname));
      if (!ASSET.test(pathname) || !(await file.exists())) return status(404, "Not found");
      return new Response(file, { headers: { "cache-control": "public, max-age=31536000, immutable" } });
    })
    .use(
      createApp(
        () => Promise.resolve(template),
        () => Promise.resolve(entry),
        () => new Response("Internal Server Error", { status: 500 }),
      ),
    )
    .listen(port);
  return {
    url: `http://localhost:${String(app.server?.port ?? port)}`,
    stop: async () => {
      await app.stop();
    },
  };
}

/**
 * Starts the server: Vite in development, the build output in production.
 *
 * @example
 * ```ts
 * const server = await start({ production: false, port: 0 });
 * ```
 */
export function start(options: { readonly production: boolean; readonly port: number }): Promise<Started> {
  return options.production ? startProduction(options.port) : startDev(options.port);
}

if (import.meta.main) {
  const server = await start({ production: Bun.env.NODE_ENV === "production", port: Number(Bun.env.PORT ?? 3000) });
  console.log(`Listening on ${server.url}`);
}
