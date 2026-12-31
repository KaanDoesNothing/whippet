/**
 * `@route` through the whole pipeline (decision 0110): only in pages, the `route` export, and the template reading
 * what the loads returned.
 */
import { describe, expect, test } from "bun:test";
import { t } from "elysia";
import { isPageFile } from "../../src/compiler/analyze";
import { compile } from "../../src/compiler/index";
import { defer, isNotFound, isRedirect, notFound, redirect, type ResolvedContext } from "../../src/index";
import { isPageRoute, type RouteInput } from "../../src/server/route";
import { writeModule } from "./load";

const PAGE = "app/pages/users/[id].whip";

const compilePage = (source: string, filename = PAGE) =>
  compile(source, { filename, id: filename.replace(/\.whip$/, "") });

const USER_PAGE = `@props
  greeting: string = "Hello"

@route
  params: t.Object({ id: t.Integer() }) // a number, from the path
  query: t.Object({ tab: t.Optional(t.String()) })
  load user = params.id === 7 ? notFound() : { id: params.id, name: "Ada" }
  load label = await Promise.resolve(user.name + "!")

h1 {greeting} {label}
p {params.id} {query.tab ?? "none"}`;

// Route loads never read the context in these tests.
const context = Object.create(null) as ResolvedContext;

function input(params: Record<string, unknown>, query: Record<string, unknown> = {}): RouteInput {
  return {
    params,
    query,
    ctx: context,
    t,
    redirect: (url) => {
      throw redirect(url);
    },
    notFound: () => {
      throw notFound();
    },
    defer,
  };
}

interface Loaded {
  readonly default: { render(props: object, options?: object): Promise<string> };
  readonly route: unknown;
}

async function load(source: string): Promise<Loaded> {
  const { code, diagnostics } = compilePage(source);
  expect(diagnostics).toEqual([]);
  const dir = writeModule(code, "Page");
  // A generated module: its default export is a component and `route` its compiled section.
  return (await import(`${dir}/Page.whip.ts`)) as Loaded;
}

describe("where @route is allowed", () => {
  test("only in files under a pages directory", () => {
    expect(isPageFile("app/pages/index.whip")).toBe(true);
    expect(isPageFile("pages/a/b.whip")).toBe(true);
    expect(isPageFile("C:\\site\\app\\pages\\index.whip")).toBe(true);
    expect(isPageFile("app/components/Card.whip")).toBe(false);
    expect(isPageFile("app/mypages/x.whip")).toBe(false);
    expect(isPageFile("pages.whip")).toBe(false);
  });

  test("WHIP3005 elsewhere, at the section, with a suggestion", () => {
    const { diagnostics, code } = compilePage("@route\n  load x = 1\n\np {x}", "views/Card.whip");
    expect(code).toBe("");
    expect(diagnostics.map((d) => [d.code, d.span.start.line, d.span.start.column, d.message, d.suggestion])).toEqual([
      [
        "WHIP3005",
        1,
        1,
        "`@route` is only allowed in pages: files inside a `pages/` directory.",
        "Move the file into `pages/`, or remove `@route` and pass the data as props.",
      ],
    ]);
  });

  test("a load may not reuse a prop, params, query or another load", () => {
    const source = "@props\n  a: string\n\n@route\n  load a = 1\n  load params = 2\n  load b = 3\n  load b = 4\n\np";
    expect(compilePage(source).diagnostics.map((d) => [d.code, d.span.start.line, d.message])).toEqual([
      ["WHIP2008", 5, "`a` is already declared."],
      ["WHIP2008", 6, "`params` is already declared by `@route`."],
      ["WHIP2008", 8, "`b` is already declared."],
    ]);
  });
});

describe("generated code", () => {
  test("exports the section as `route` and reads its result in render", () => {
    const { code } = compilePage(USER_PAGE);
    expect(code).toContain("const $route = $w.route({");
    expect(code).toContain("export { $route as route };");
    // The trailing comment of the schema cannot swallow the generated code after it.
    expect(code).toContain("// a number, from the path\n), query: (t.Object({ tab: t.Optional(t.String()) })) }),");
    expect(code).toContain('const user = await (params.id === 7 ? notFound() : { id: params.id, name: "Ada" });');
    expect(code).toContain("return { params, query, user, label };");
    expect(code).toContain(
      'const { params, query, user, label } = $w.routeData($ctx, $route, "app/pages/users/[id]");',
    );
  });

  test("a page without schemas gets null schemas; a file without @route exports no route", () => {
    expect(compilePage("@route\n  load x = 1\n\np {x}").code).toContain(
      "schemas: (t) => ({ params: null, query: null }),",
    );
    expect(compilePage("p hi").code).not.toContain("route");
  });

  test("the route builds its schemas with the t it is given and runs the loads in order", async () => {
    const module = await load(USER_PAGE);
    const route = module.route;
    if (!isPageRoute(route)) throw new Error("expected a route export");
    const schemas = route.schemas(t);
    expect(JSON.stringify(schemas.params)).toBe(JSON.stringify(t.Object({ id: t.Integer() })));
    expect(await route.load(input({ id: 3 }, { tab: "posts" }))).toEqual({
      params: { id: 3 },
      query: { tab: "posts" },
      user: { id: 3, name: "Ada" },
      label: "Ada!",
    });
    const missing = await route.load(input({ id: 7 })).catch((error: unknown) => error);
    expect(isNotFound(missing)).toBe(true);
  });

  test("render reads the route data; without it, it explains how to mount pages", async () => {
    const module = await load(USER_PAGE);
    const route = { params: { id: 3 }, query: {}, user: { id: 3 }, label: "Ada!" };
    expect(await module.default.render({}, { route })).toBe("<h1>Hello Ada!</h1><p>3 none</p>");
    await expect(module.default.render({})).rejects.toThrow(
      'app/pages/users/[id] has a @route section, so it renders only as a page: mount its pages directory with whippet({ pages: "./app/pages" })',
    );
  });

  test("redirect() and notFound() inside a load are the built-ins that throw", async () => {
    const module = await load('@route\n  load go = redirect("/login")\n\np');
    const route = module.route;
    if (!isPageRoute(route)) throw new Error("expected a route export");
    const thrown = await route.load(input({})).catch((error: unknown) => error);
    expect(isRedirect(thrown) && thrown.location).toBe("/login");
  });
});
