/* eslint-disable @typescript-eslint/require-await -- stand-ins for compiled code, whose methods are async whether or not they await. */
/**
 * A hand-written listening live component (decision 0420) and an app serving it, for the push tests.
 */
import { Elysia } from "elysia";
import { whippet, type WhippetOptions } from "../../src/elysia";
import type { Context } from "../../src/index";
import { Forbidden } from "../../src/server/forbidden";
import { component, escape, head, type Component, type LiveDefinition, type LiveEnv } from "../../src/server/runtime";

export const SECRET = "r".repeat(32);

/** The "database" the component loads from. */
export const store = { orders: [] as string[], loads: 0 };

const who = (env: LiveEnv): string => String(Reflect.get(env.ctx, "who") ?? "guest");

export const ordersLive: LiveDefinition = {
  state: {},
  bindings: [],
  async init() {
    return {};
  },
  async guard(env) {
    if (who(env) === "banned") throw new Forbidden();
  },
  async topics(env) {
    return ["orders", `orders:${who(env)}`];
  },
  async load() {
    store.loads += 1;
    return { orders: [...store.orders] };
  },
  actions: Object.create(null) as LiveDefinition["actions"],
  async render(env) {
    const orders = Array.isArray(env.loads.orders) ? env.loads.orders.map(String) : [];
    return `<ul>${orders.map((order) => `<li>${escape(order)}</li>`).join("")}</ul>`;
  },
};

export const Orders: Component<object> = component<object>({
  name: "Orders",
  id: "test/realtime/Orders",
  render: () => Promise.reject(new Error("never called for a live component")),
  live: ordersLive,
});

/** A live component without `listen`, which cannot be refreshed. */
export const Plain: Component<object> = component<object>({
  name: "Plain",
  id: "test/realtime/Plain",
  render: () => Promise.reject(new Error("never called")),
  live: {
    state: {},
    bindings: [],
    init: (env) => ordersLive.init(env),
    guard: (env) => ordersLive.guard(env),
    load: (env) => ordersLive.load(env),
    actions: ordersLive.actions,
    render: (env) => ordersLive.render(env),
  },
});

const Page = component<object>({
  name: "Page",
  id: "test/realtime/Page",
  render: async (_props, ctx) =>
    `<html><head>${head()}</head><body>${await Orders.render({}, { context: ctx.context })}</body></html>`,
});

function context({ request }: { request: Request }): Context {
  const value = request.headers.get("x-user");
  // Tests read `who` through Reflect; Context may have required fields in this program.
  return Object.assign(Object.create(null) as object, value === null ? {} : { who: value });
}

/** An app serving the orders at `/` and the plain component at `/plain`, identity from `x-user`. */
export function pushApp(overrides: Partial<WhippetOptions> = {}) {
  return new Elysia()
    .use(
      whippet({
        secret: SECRET,
        context,
        identity: (ctx) => String(Reflect.get(ctx, "who") ?? "guest"),
        production: false,
        ...overrides,
      }),
    )
    .get("/", ({ render }) => render(Page, {}))
    .get("/plain", ({ render }) =>
      render(
        component<object>({
          name: "PlainPage",
          id: "test/realtime/PlainPage",
          render: async (_p, ctx) => Plain.render({}, { context: ctx.context }),
        }),
        {},
      ),
    );
}

export type PushApp = ReturnType<typeof pushApp>;

/** Renders a page and returns its first live root's snapshot and listen token. */
export async function firstRender(
  app: PushApp,
  user?: string,
  path = "/",
): Promise<{ html: string; snapshot: string; listen: string | null }> {
  const response = await app.handle(
    new Request(`http://localhost${path}`, user === undefined ? {} : { headers: { "x-user": user } }),
  );
  const html = await response.text();
  const snapshot = /data-whippet="([^"]+)"/.exec(html)?.[1];
  if (snapshot === undefined) throw new Error(`no snapshot in ${html}`);
  return { html, snapshot, listen: /data-w-listen="([^"]+)"/.exec(html)?.[1] ?? null };
}

/** Posts JSON same-origin, as the browser does. */
export function postJson(
  app: PushApp,
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
  signal?: AbortSignal,
): Promise<Response> {
  return app.handle(
    new Request(`http://localhost${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", ...headers },
      body: JSON.stringify(body),
      ...(signal === undefined ? {} : { signal }),
    }),
  );
}

/** Decodes a token's payload, as anyone holding one can. */
export function payloadOf(token: string): Record<string, unknown> {
  const [payload = ""] = token.split(".");
  // JSON.parse is typed `any`; the payload is a JSON object.
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
}

/** Reads a stream until `until` matches the text so far, or the time runs out. */
export async function readUntil(response: Response, until: (text: string) => boolean, timeout = 2000): Promise<string> {
  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
  if (reader === undefined) throw new Error("no body");
  let text = "";
  const deadline = Date.now() + timeout;
  while (!until(text) && Date.now() < deadline) {
    const next = await Promise.race([
      reader.read(),
      Bun.sleep(Math.max(0, deadline - Date.now())).then(() => ({ done: true, value: undefined })),
    ]);
    if (next.done || next.value === undefined) break;
    text += next.value;
  }
  reader.releaseLock();
  return text;
}
