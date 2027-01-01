import { describe, expect, spyOn, test } from "bun:test";
import { Elysia } from "elysia";
import { whippet, type WhippetOptions } from "../../src/elysia";
import { isRedirect, redirect, type Component, type Context } from "../../src/index";
import { children, component, type RenderContext } from "../../src/server/runtime";

const SECRET = "x".repeat(32);
// These tests read no Context field. The assertion keeps them type-checking whatever fields an application adds
// to Context in the same TypeScript program (examples/admin adds `user`).
const emptyContext = (): Context => Object.create(null) as Context;

/** Hand-written stand-in for a compiled component: what codegen emits, per decision 0003, minus the template. */
function fake<Props>(
  name: string,
  render: (props: Props, ctx: RenderContext) => string | Promise<string>,
): Component<Props> {
  return component<Props>({ name, id: `test/${name}`, render: (props, ctx) => Promise.resolve(render(props, ctx)) });
}

const Hello = fake<{ name: string }>("Hello", (props) => `<p>Hello ${props.name}</p>`);
const Layout = fake<{ title: string }>(
  "Layout",
  async (props, ctx) => `<title>${props.title}</title><main>${await children(ctx)}</main>`,
);

function app(overrides: Partial<WhippetOptions> = {}) {
  return new Elysia().use(
    whippet({ secret: SECRET, context: emptyContext, identity: () => "guest", production: false, ...overrides }),
  );
}

const get = (path: string) => new Request(`http://localhost${path}`);

describe("secret", () => {
  test("accepts 32 bytes", () => {
    expect(() => app()).not.toThrow();
  });

  test("refuses a string shorter than 32 bytes", () => {
    expect(() => app({ secret: "x".repeat(31) })).toThrow("secret is 31 bytes; use at least 32");
  });

  test("counts UTF-8 bytes, not characters", () => {
    // 11 three-byte characters are 33 bytes, 10 are 30.
    expect(() => app({ secret: "€".repeat(11) })).not.toThrow();
    expect(() => app({ secret: "€".repeat(10) })).toThrow("30 bytes");
  });

  test("checks every key of a rotation array", () => {
    expect(() => app({ secret: [SECRET, SECRET] })).not.toThrow();
    expect(() => app({ secret: [SECRET, "short"] })).toThrow("secret[1] is 5 bytes");
  });

  test("refuses an empty array and an empty string", () => {
    expect(() => app({ secret: [] })).toThrow("at least one key");
    expect(() => app({ secret: "" })).toThrow("secret is empty");
  });
});

describe("path", () => {
  test("accepts the default and custom absolute paths", () => {
    expect(() => app({ path: "/_live" })).not.toThrow();
  });

  test("refuses relative or trailing-slash paths", () => {
    expect(() => app({ path: "_whippet" })).toThrow("must be an absolute path");
    expect(() => app({ path: "/" })).toThrow("must be an absolute path");
    expect(() => app({ path: "/x/" })).toThrow("must be an absolute path");
  });
});

describe("render", () => {
  test("returns HTML with charset and status 200", async () => {
    const res = await app()
      .get("/", ({ render }) => render(Hello, { name: "Ada" }))
      .handle(get("/"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(await res.text()).toBe("<p>Hello Ada</p>");
  });

  test("uses the given status", async () => {
    const res = await app()
      .get("/", ({ render }) => render(Hello, { name: "Ada" }, { status: 401 }))
      .handle(get("/"));
    expect(res.status).toBe(401);
  });

  test("wraps the page in a layout as its children", async () => {
    const res = await app()
      .get("/", ({ render }) =>
        render(Hello, { name: "Ada" }, { status: 201, layout: Layout, layoutProps: { title: "Home" } }),
      )
      .handle(get("/"));
    expect(res.status).toBe(201);
    expect(await res.text()).toBe("<title>Home</title><main><p>Hello Ada</p></main>");
  });

  // Changed in milestone 3 (decision 0103): the resolved context is a copy of the application's context with a
  // non-enumerable `session`, so it is no longer the same object; its fields are.
  test("passes the resolved context to components and routes", async () => {
    let seen: unknown;
    const Probe = fake<Record<string, never>>("Probe", (_props, ctx) => {
      seen = ctx.context;
      return "";
    });
    const context = Object.assign(emptyContext(), { marker: 42 });
    let routeCtx: unknown;
    const res = await app({ context: () => Promise.resolve(context) })
      .get("/", async ({ render, whippet: ctx, session }) => {
        routeCtx = ctx;
        expect(ctx.session).toBe(session);
        return render(Probe, {});
      })
      .handle(get("/"));
    expect(res.status).toBe(200);
    expect(seen).toBe(routeCtx);
    expect(seen).toEqual({ marker: 42 });
    expect(Object.keys(seen as object)).toEqual(["marker"]);
  });

  test("applies to routes in groups", async () => {
    const res = await app()
      .group("/admin", (admin) => admin.get("/", ({ render }) => render(Hello, { name: "group" })))
      .handle(get("/admin"));
    expect(await res.text()).toBe("<p>Hello group</p>");
  });

  test("type-checks props", () => {
    const routes = app().get("/", ({ render }) => {
      // @ts-expect-error -- `name` must be a string.
      void render(Hello, { name: 1 });
      // @ts-expect-error -- `name` is required.
      void render(Hello, {});
      // @ts-expect-error -- layout props are checked against the layout.
      void render(Hello, { name: "a" }, { layout: Layout, layoutProps: { heading: "x" } });
      // @ts-expect-error -- a layout needs its props.
      void render(Hello, { name: "a" }, { layout: Layout });
      return "ok";
    });
    expect(routes).toBeDefined();
  });
});

describe("redirect", () => {
  test("a redirect thrown in a route becomes a 303", async () => {
    const res = await app()
      .get("/admin", () => {
        throw redirect("/login");
      })
      .handle(get("/admin"));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/login");
  });

  test("a redirect thrown while building the context becomes a 303", async () => {
    const res = await app({
      context: () => {
        throw redirect("/login");
      },
    })
      .get("/", () => "unreachable")
      .handle(get("/"));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/login");
  });

  test("a redirect thrown during rendering becomes a 303", async () => {
    const Guarded = fake<Record<string, never>>("Guarded", () => {
      throw redirect("/admin");
    });
    const res = await app()
      .get("/", ({ render }) => render(Guarded, {}))
      .handle(get("/"));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/admin");
  });
});

describe("errors", () => {
  const Broken = fake<Record<string, never>>("Broken", () => {
    throw new Error("database password is hunter2");
  });

  test("production hides details, shows an id and logs the error with it", async () => {
    const logged: { error: unknown; id: string }[] = [];
    const res = await app({ production: true, onError: (error, id) => logged.push({ error, id }) })
      .get("/", ({ render }) => render(Broken, {}))
      .handle(get("/"));
    const body = await res.text();
    expect(res.status).toBe(500);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(body).not.toContain("hunter2");
    expect(logged).toHaveLength(1);
    const [entry] = logged;
    expect(entry?.error).toBeInstanceOf(Error);
    expect(body).toContain(`Error id: <code>${entry?.id ?? "missing"}</code>`);
  });

  test("production keeps Elysia's own response for client errors", async () => {
    const res = await app({ production: true })
      .get("/", () => "ok")
      .handle(get("/missing"));
    expect(res.status).toBe(404);
  });

  test("development leaves the error to Elysia", async () => {
    const logged: unknown[] = [];
    const res = await app({ production: false, onError: (error) => logged.push(error) })
      .get("/", ({ render }) => render(Broken, {}))
      .handle(get("/"));
    expect(res.status).toBe(500);
    expect(logged).toHaveLength(0);
  });
});

describe("redirect()", () => {
  test("accepts paths and http(s) URLs", () => {
    for (const url of ["/login", "./x", "../x", "?page=2", "#top", "https://example.com/a", "HTTP://example.com"]) {
      expect(redirect(url).location).toBe(url);
    }
  });

  test("refuses other schemes, protocol-relative URLs and control characters", () => {
    for (const url of [
      "javascript:alert(1)",
      "data:text/html,x",
      "//evil.example",
      String.raw`/\evil.example`,
      "login",
      "/a\r\nSet-Cookie: x=1",
    ]) {
      expect(() => redirect(url)).toThrow(TypeError);
    }
  });

  test("is recognised across copies by its brand", () => {
    expect(isRedirect(redirect("/x"))).toBe(true);
    expect(isRedirect(new Error("/x"))).toBe(false);
    expect(isRedirect(null)).toBe(false);
    expect(redirect("/x")).toBeInstanceOf(Error);
  });
});

test("path answers live component actions with POST only (decision 0182)", async () => {
  const post = await app().handle(new Request("http://localhost/_whippet", { method: "POST" }));
  expect(post.status).toBe(400);
  const get = await app().handle(new Request("http://localhost/_whippet"));
  expect(get.status).toBe(404);
});

describe("defaults", () => {
  test("without a log option, production errors go to console.error as a JSON line with their id (decision 0584)", async () => {
    const spy = spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const res = await app({ production: true })
        .get("/", () => {
          throw new Error("boom");
        })
        .handle(get("/"));
      const body = await res.text();
      expect(res.status).toBe(500);
      const line = JSON.parse(String(spy.mock.calls[0]?.[0])) as {
        message: string;
        requestId: string;
        error: { message: string };
      };
      expect(line.message).toBe("server error");
      expect(line.requestId).toMatch(/^[0-9a-f-]{36}$/);
      expect(line.error.message).toBe("boom");
      expect(body).toContain(line.requestId);
    } finally {
      spy.mockRestore();
    }
  });

  test("without a context option, routes receive an empty context", async () => {
    // Only valid while Context has no required field, which holds for this test program (decision 0030).
    const options = { secret: SECRET, production: false } as WhippetOptions;
    const res = await new Elysia()
      .use(whippet(options))
      .get("/", ({ whippet: ctx }) => Object.keys(ctx).length.toString())
      .handle(get("/"));
    expect(await res.text()).toBe("0");
  });
});
