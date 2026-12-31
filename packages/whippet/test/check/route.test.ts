/**
 * `whippet check` types `@route` (decision 0110): `params` and `query` have their schema's static type, loads are
 * awaited, `ctx` carries the session, and `redirect()` and `notFound()` return `never`.
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { parse } from "../../src/compiler/parser";
import { shadow } from "../../src/compiler/shadow";
import { problems, project, TYPE_CHECK_TIMEOUT } from "./helpers";

setDefaultTimeout(TYPE_CHECK_TIMEOUT);

const DB = `export function findUser(id: number): { name: string } | null { return id > 0 ? { name: "Ada" } : null; }`;

function pageProblems(source: string, path = "pages/users/[id].whip"): string[] {
  return problems(project({ [path]: source, "db.ts": DB })).map((line) => line.slice(path.length + 1));
}

describe("@route in whippet check", () => {
  test("a correct page has no problems", () => {
    const source = `@import { findUser } from "../../db"

@route
  params: t.Object({ id: t.Integer() })
  query: t.Object({ tab: t.Optional(t.String()) })
  load user = findUser(params.id) ?? notFound()
  load session = ctx.session.id
  load label = await Promise.resolve(user.name.toUpperCase())

h1 {label} {query.tab ?? "profile"} {session ?? "guest"}
p {params.id.toFixed(0)}`;
    expect(pageProblems(source)).toEqual([]);
  });

  test("params and query have their schema's types, in loads and in the template", () => {
    const source = `@route
  params: t.Object({ id: t.Integer() })
  load bad = params.id.toUpperCase()

p {params.nope}`;
    expect(pageProblems(source)).toEqual([
      "WHIP5001 3:24 Property 'toUpperCase' does not exist on type 'number'. (TS2339)",
      "WHIP5001 5:11 Property 'nope' does not exist on type '{ id: number; }'. (TS2339)",
    ]);
  });

  test("without schemas they are the strings Elysia passes", () => {
    const source = `@route
  load n = params.id.toExponential() + (query.q?.length ?? 0)

p {n}`;
    expect(pageProblems(source)).toEqual([
      "WHIP5001 2:22 Property 'toExponential' does not exist on type 'string'. (TS2339)",
    ]);
  });

  test("a load that is not awaited would be a promise; loads are awaited", () => {
    expect(pageProblems("@route\n  load n = Promise.resolve(1)\n\np {n.toFixed(0)}")).toEqual([]);
  });

  test("WHIP3005 outside pages, still type-checked", () => {
    expect(pageProblems("@route\n  load n = 1\n\np {n.foo}", "views/Card.whip")).toEqual([
      "WHIP3005 1:1 `@route` is only allowed in pages: files inside a `pages/` directory.",
      "WHIP5001 4:6 Property 'foo' does not exist on type 'number'. (TS2339)",
    ]);
  });

  test("@route and @server keep their built-ins apart", () => {
    const source = "@route\n  load a = 1\n\n@server\n  load b = ctx\n\np {a} {String(b)}";
    expect(shadow(parse(source, "pages/x.whip").file, source, { filename: "pages/x.whip" }).code).toContain(
      "async function $$routeLoad() {\nconst { ctx, t, redirect, notFound, defer } = $$route();",
    );
  });
});
