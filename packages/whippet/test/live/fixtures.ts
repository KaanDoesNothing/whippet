/* eslint-disable @typescript-eslint/require-await -- stand-ins for compiled code, whose methods are async whether or not they await. */
/**
 * Hand-written stand-ins for compiled live components (decision 0170), so the server can be tested without the
 * compiler, and an app that serves them.
 */
import { Elysia, t } from "elysia";
import { whippet, type WhippetOptions } from "../../src/elysia";
import { type Context } from "../../src/index";
import { Forbidden } from "../../src/server/forbidden";
import {
  component,
  escape,
  failure,
  type Component,
  type LiveDefinition,
  type LiveEnv,
} from "../../src/server/runtime";

export const SECRET = "s".repeat(32);
export const OLD_SECRET = "o".repeat(32);

/** Counts guard calls, so tests can see that the guard runs before every action. */
export const calls = { guard: 0, init: 0, actions: [] as string[] };

const who = (env: LiveEnv): string => String(Reflect.get(env.ctx, "who") ?? "guest");
const items = (env: LiveEnv): string[] => {
  const value = env.state.items;
  return Array.isArray(value) ? value.map(String) : [];
};

const actions: LiveDefinition["actions"] = Object.assign(Object.create(null) as LiveDefinition["actions"], {
  add: {
    params: [],
    async run(env: LiveEnv) {
      calls.actions.push("add");
      const draft = String(env.state.draft).trim();
      if (draft === "") {
        env.fail({ draft: "Enter a task." });
        return env.fail({ draft: "Second message, never shown.", other: "Also shown." });
      }
      env.state.items = [...items(env), draft];
      env.state.draft = "";
      env.dispatch("added", { title: draft });
      return undefined;
    },
  },
  remove: {
    params: [t.Number({ minimum: 0 })],
    async run(env: LiveEnv, [index]: unknown[]) {
      calls.actions.push("remove");
      env.state.items = items(env).filter((_, i) => i !== index);
      return undefined;
    },
  },
  rename: {
    params: [t.String({ maxLength: 10 }), t.Boolean()],
    async run(env: LiveEnv, [name, upper]: unknown[]) {
      env.state.draft = upper === true ? String(name).toUpperCase() : String(name);
      return undefined;
    },
  },
  failByValue: {
    params: [],
    async run() {
      return failure({ draft: "Returned without env.fail." });
    },
  },
  leave: {
    params: [],
    async run(env: LiveEnv) {
      env.redirect("/login");
    },
  },
  boom: {
    params: [],
    async run() {
      throw new Error("database password is hunter2");
    },
  },
  // A DOMException carries a numeric `code` of its own, which Elysia would take for its error code (decision 0840).
  timeout: {
    params: [],
    async run() {
      throw new DOMException("The query for hunter2 timed out.", "TimeoutError");
    },
  },
  badState: {
    params: [],
    async run(env: LiveEnv) {
      env.state.page = new Date(0);
      return undefined;
    },
  },
  breakSchema: {
    params: [],
    async run(env: LiveEnv) {
      env.state.draft = 42;
      return undefined;
    },
  },
  forbid: {
    params: [],
    async run() {
      throw new Forbidden("Only admins.");
    },
  },
});

/** A todo list: schema-backed `draft` and `form`, plain-typed `page` and `items`. */
export const todosLive: LiveDefinition = {
  state: {
    draft: t.String({ maxLength: 20 }),
    form: t.Object({ name: t.String(), address: t.Object({ city: t.String() }) }),
    page: null,
    items: null,
  },
  bindings: ["draft", "form.address.city", "form.name"],
  async init(env) {
    calls.init++;
    return {
      draft: "",
      form: { name: typeof env.props.title === "string" ? env.props.title : "", address: { city: "" } },
      page: 1,
      items: [],
    };
  },
  async guard(env) {
    calls.guard++;
    const user = who(env);
    if (user === "banned") throw new Forbidden();
    if (user === "nobody") env.redirect("/login");
  },
  async load(env) {
    return { count: items(env).length, user: who(env) };
  },
  actions,
  async render(env) {
    const list = items(env)
      .map((item) => `<li>${escape(item)}</li>`)
      .join("");
    return (
      `<input value="${escape(env.state.draft)}"><ul>${list}</ul>` +
      `<p class="error">${escape(env.errors.draft)}</p><b>${escape(env.loads.count)}</b>`
    );
  },
};

export const Todos: Component<{ title?: string }> = component<{ title?: string }>({
  name: "Todos",
  id: "test/live/Todos",
  render: () => Promise.reject(new Error("never called for a live component")),
  live: todosLive,
});

/** A live component that renders another live component: refused at render time. */
export const Outer = component<object>({
  name: "Outer",
  id: "test/live/Outer",
  render: () => Promise.reject(new Error("never called")),
  live: {
    state: {},
    bindings: [],
    init: async () => ({}),
    guard: async () => undefined,
    load: async () => ({}),
    actions: Object.create(null) as LiveDefinition["actions"],
    render: async (env) => `<section>${await Todos.render({}, { context: env.ctx })}</section>`,
  },
});

/** A page with the todo list in it. */
export const Page: Component<{ title: string }> = component<{ title: string }>({
  name: "Page",
  id: "test/live/Page",
  render: async (props, ctx) => `<main>${await Todos.render({ title: props.title }, { context: ctx.context })}</main>`,
});

/** The application's context: who the request says it is, from the `x-user` header (tests only). */
function context({ request }: { request: Request }): Context {
  const value = request.headers.get("x-user");
  // Tests read `who` through Reflect; Context may have required fields in this program (examples/admin).
  return Object.assign(Object.create(null) as object, value === null ? {} : { who: value });
}

/**
 * An app serving the page at `/`, with identity from the `x-user` header.
 */
export function liveApp(overrides: Partial<WhippetOptions> = {}) {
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
    .get("/", ({ render }) => render(Page, { title: "Todos" }));
}

type App = ReturnType<typeof liveApp>;

/** Renders the page and returns its snapshot. */
export async function firstSnapshot(app: App, user?: string): Promise<string> {
  const response = await app.handle(
    new Request("http://localhost/", user === undefined ? {} : { headers: { "x-user": user } }),
  );
  const html = await response.text();
  const match = /data-whippet="([^"]+)"/.exec(html);
  if (!match?.[1]) throw new Error(`no snapshot in ${html}`);
  return match[1];
}

/** Posts an action as the browser runtime does: same-origin JSON. */
export function post(
  app: App,
  body: unknown,
  init: { headers?: Record<string, string>; raw?: string; path?: string } = {},
): Promise<Response> {
  return app.handle(
    new Request(`http://localhost${init.path ?? "/_whippet"}`, {
      method: "POST",
      headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", ...init.headers },
      body: init.raw ?? JSON.stringify(body),
    }),
  );
}

/** Decodes a snapshot's payload, as anyone holding one can. */
export function readSnapshot(token: string): Record<string, unknown> {
  const [payload = ""] = token.split(".");
  // JSON.parse is typed `any`; a snapshot payload is a JSON object.
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
}
