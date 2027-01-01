import { describe, expect, test } from "bun:test";
import type { Action, State } from "../../src/compiler/ast";
import { parse, sourceOffset } from "../../src/compiler/parser";
import { errors, parseOk, sliceOf } from "./helpers";

describe("@import", () => {
  test("value, type-only, side-effect and multi-line imports", () => {
    const file = parseOk(
      '@import { a } from "./a"\n@import type { B } from "./b"\n@import "./c.css"\n@import {\n  d,\n  e,\n} from "./d"\np',
    );
    expect(file.imports.map((i) => [i.source, i.typeOnly])).toEqual([
      ["./a", false],
      ["./b", true],
      ["./c.css", false],
      ["./d", false],
    ]);
    expect(file.imports[0]?.statement.code).toBe('import { a } from "./a"');
    expect(file.imports[3]?.statement.code).toBe('import {\n  d,\n  e,\n} from "./d"');
  });

  test("errors point into the statement", () => {
    expect(errors('@import { x } frm "y"')).toEqual(["WHIP2009 1:15"]);
    expect(errors("@import x = 1")).toEqual(["WHIP2009 1:13"]);
    expect(errors("@import { x,\np")).toEqual(["WHIP1004 1:9"]);
    expect(errors('@import "a"\n  p')).toEqual(["WHIP1003 2:1"]);
  });

  test("indented section lines under an import point to the missing @server line (decision 0875)", () => {
    const help = (source: string) => parse(source, "t.whip").diagnostics.map((d) => d.suggestion);
    expect(help('@import { a } from "./a"\n\n  state draft = ""\n  load todos = a()\n\np')).toEqual([
      "`state` lines belong to a section: put `@server` (or `@client`) on its own line above them.",
    ]);
    expect(help('@import "a"\n  p')).toEqual(["Remove the indentation."]);
  });
});

describe("@props", () => {
  test("types and defaults", () => {
    const source =
      "@props\n  title: string\n  points: { month: string, cents: number }[]\n  href: string | null = null\n  f: (a: number) => void = () => {}";
    const props = parseOk(source).props?.props ?? [];
    expect(props.map((p) => [p.name, p.type.code, p.defaultValue?.code ?? null])).toEqual([
      ["title", "string", null],
      ["points", "{ month: string, cents: number }[]", null],
      ["href", "string | null", "null"],
      ["f", "(a: number) => void", "() => {}"],
    ]);
    expect(sliceOf(source, props[2]?.type ?? props[0]!.type)).toBe("string | null");
  });

  test("errors", () => {
    expect(errors("@props\n  a?: string")).toEqual(["WHIP2008 2:3"]);
    expect(errors("@props\n  b string")).toEqual(["WHIP2008 2:3"]);
    expect(errors("@props\n  c: = 1")).toEqual(["WHIP2005 2:6"]);
    expect(errors("@props\n  d: string =")).toEqual(["WHIP2005 2:14"]);
    expect(errors("@props\n  e: string<")).toEqual(["WHIP2005 2:12"]);
    expect(errors("@props x")).toEqual(["WHIP2011 1:8"]);
    expect(errors("@props\n  a: string\n    b: string")).toEqual(["WHIP1003 3:1"]);
  });
});

describe("@server", () => {
  const source = [
    "@server",
    "  guard requireUser(ctx)",
    '  state draft: t.String({ maxLength: 200 }) = ""',
    '  state sort: "a" | "b" = "a"',
    "  state page = 1",
    "  state form: t.Object({",
    "    name: t.String(),",
    "  }) = getSettings()",
    "  load todos = listTodos(ctx.user!.id, page)",
    "",
    "  // A comment between declarations.",
    "  action refresh()",
    "",
    "  action move(",
    "    id: t.Integer(),",
    '    to: t.UnionEnum(["a", "b"]),',
    "  )",
    "    if (!ok(id)) return fail({ list: `Order ${id} changed.` })",
    "    const text = `line one",
    "line two`",
    "",
    "    if (x) {",
    "      y()",
    "    }",
    "",
    "p",
  ].join("\n");

  test("every declaration", () => {
    const server = parseOk(source).server;
    expect(server?.declarations.map((d) => d.kind)).toEqual([
      "Guard",
      "State",
      "State",
      "State",
      "State",
      "Load",
      "Action",
      "Action",
    ]);
    const states = server?.declarations.filter((d): d is State => d.kind === "State") ?? [];
    expect(states.map((s) => [s.name, s.schema?.code ?? null, s.type?.code ?? null, s.init.code])).toEqual([
      ["draft", "t.String({ maxLength: 200 })", null, '""'],
      ["sort", null, '"a" | "b"', '"a"'],
      ["page", null, null, "1"],
      ["form", "t.Object({\n  name: t.String(),\n})", null, "getSettings()"],
    ]);
  });

  test("actions: empty, multi-line params and bodies", () => {
    const actions = parseOk(source).server?.declarations.filter((d): d is Action => d.kind === "Action") ?? [];
    expect(actions[0]).toMatchObject({ name: "refresh", params: [], body: null });
    const move = actions[1];
    expect(move?.params.map((p) => [p.name, p.schema.code])).toEqual([
      ["id", "t.Integer()"],
      ["to", 't.UnionEnum(["a", "b"])'],
    ]);
    expect(move?.body?.code).toBe(
      "if (!ok(id)) return fail({ list: `Order ${id} changed.` })\nconst text = `line one\nline two`\n\nif (x) {\n  y()\n}",
    );
  });

  test("positions inside a dedented body map back to the file", () => {
    const move = parseOk(source).server?.declarations.at(-1);
    if (move?.kind !== "Action" || move.body === null) throw new Error("expected an action body");
    const inBody = move.body.code.indexOf("y()");
    expect(source.slice(sourceOffset(move.body, inBody), sourceOffset(move.body, inBody) + 3)).toBe("y()");
  });

  test("errors in bodies have exact positions", () => {
    expect(errors("@server\n  action a()\n    const = 1\n    b()")).toEqual(["WHIP2005 3:11"]);
    expect(errors("@server\n  action a()\n    f(\n  state x = 1")).toEqual(["WHIP1004 3:6"]);
    expect(errors("@server\n  action a()\n  \tb()")).toEqual(["WHIP1001 3:3"]);
  });

  test("declaration errors", () => {
    expect(errors("@server\n  state x")).toEqual(["WHIP2008 2:10"]);
    expect(errors("@server\n  state x: number")).toEqual(["WHIP2008 2:3"]);
    expect(errors("@server\n  state x: = 1")).toEqual(["WHIP2008 2:10"]);
    expect(errors("@server\n  state")).toEqual(["WHIP2008 2:3"]);
    expect(errors("@server\n  state 1 = 2")).toEqual(["WHIP2008 2:3"]);
    expect(errors("@server\n  guard")).toEqual(["WHIP2008 2:3"]);
    expect(errors("@server\n  load x")).toEqual(["WHIP2008 2:3"]);
    expect(errors("@server\n  load = 1")).toEqual(["WHIP2008 2:3"]);
    expect(errors("@server\n  action go")).toEqual(["WHIP2008 2:3"]);
    expect(errors("@server\n  action")).toEqual(["WHIP2008 2:3"]);
    expect(errors("@server\n  action go() x")).toEqual(["WHIP2011 2:15"]);
    expect(errors("@server\n  action go(id)")).toEqual(["WHIP2008 2:13"]);
    expect(errors("@server\n  action go(a: t.X(),, b: t.Y())")).toEqual(["WHIP2008 2:22"]);
    expect(errors("@server\n  action go(: t.X())")).toEqual(["WHIP2008 2:13"]);
    expect(errors("@server\n  action go(\n  p")).toEqual(["WHIP1004 2:12", "WHIP2008 3:3"]);
    expect(errors("@server\n  stat x = 1\n    more")).toEqual(["WHIP2008 2:3"]);
    expect(errors("@server\n  state x = 1\n    more")).toEqual(["WHIP1003 3:1"]);
    expect(errors("@server extra")).toEqual(["WHIP2011 1:9"]);
  });
});

describe("@client", () => {
  test("state only", () => {
    const client = parseOk("@client\n  state open = false\n  state n: number | null = null").client;
    expect(client?.states.map((s) => s.name)).toEqual(["open", "n"]);
    expect(errors("@client\n  load x = 1")).toEqual(["WHIP2008 2:3"]);
    expect(errors("@client x")).toEqual(["WHIP2011 1:9"]);
  });
});

describe("@style", () => {
  test("header variants", () => {
    const cases: [string, string, boolean][] = [
      ["@style", "css", true],
      ["@style css", "css", true],
      ["@style scss", "scss", true],
      ["@style sass global", "sass", false],
      ["@style global", "css", false],
      ["@style less", "less", true],
    ];
    for (const [header, lang, scoped] of cases) {
      expect(parseOk(`${header}\n  a { b: c }`).style).toMatchObject({ lang, scoped });
    }
  });

  test("the body is verbatim: braces and // lines are stylesheet text", () => {
    const source =
      "@style scss\n  // a Sass comment\n  .card {\n    padding: {gap};\n\n    &:hover { outline: 0 }\n  }\n\np";
    const file = parseOk(source);
    expect(file.style?.source.code).toBe(
      "// a Sass comment\n.card {\n  padding: {gap};\n\n  &:hover { outline: 0 }\n}",
    );
    expect(file.body).toHaveLength(1);
    expect(sliceOf(source, file.style!.source)).toContain("// a Sass comment");
  });

  test("indented sass keeps its relative indentation", () => {
    const file = parseOk("@style sass\n\n    .a\n      color: red\n    .b\n      color: blue\np");
    expect(file.style?.source.code).toBe(".a\n  color: red\n.b\n  color: blue");
  });

  test("an empty body", () => {
    const file = parseOk("@style\np");
    expect(file.style?.source.code).toBe("");
    expect(file.body).toHaveLength(1);
  });

  test("header errors", () => {
    expect(errors("@style scss scoped")).toEqual(["WHIP2008 1:13"]);
    expect(errors("@style scoped")).toEqual(["WHIP2008 1:8"]);
    expect(errors("@style global scss")).toEqual(["WHIP2011 1:15"]);
    expect(errors("@style scss less")).toEqual(["WHIP2011 1:13"]);
    expect(errors("@style scs")).toEqual(["WHIP2011 1:8"]);
    expect(errors("@style banana")).toEqual(["WHIP2011 1:8"]);
    expect(errors("@style global global")).toEqual(["WHIP2011 1:15"]);
    const [scoped] = parse("@style scoped", "t.whip").diagnostics;
    expect(scoped?.suggestion).toBe("Styles are scoped by default; remove `scoped`.");
  });
});

describe("@route", () => {
  test("params, query and loads, in source order", () => {
    const source =
      "@route\n  params: t.Object({ id: t.Integer() })\n  query: t.Object({\n    page: t.Optional(t.Integer()),\n  })\n" +
      "  load user = findUser(params.id) ?? notFound()\n  load posts = await listPosts(user.id)\n\nh1 {user.name}";
    const route = parseOk(source).route;
    expect(route?.params?.schema.code).toBe("t.Object({ id: t.Integer() })");
    expect(route?.query?.schema.code).toBe("t.Object({\n  page: t.Optional(t.Integer()),\n})");
    expect(route?.loads.map((load) => [load.name, load.expression.code])).toEqual([
      ["user", "findUser(params.id) ?? notFound()"],
      ["posts", "await listPosts(user.id)"],
    ]);
    expect(sliceOf(source, route!.params!.schema)).toBe("t.Object({ id: t.Integer() })");
    expect(route?.params?.span.start).toMatchObject({ line: 2, column: 3 });
  });

  test("an empty section and one with only loads", () => {
    expect(parseOk("@route\np").route).toMatchObject({ params: null, query: null, loads: [] });
    expect(parseOk("@route\n  load x = 1\np").route?.loads).toHaveLength(1);
  });

  test("errors name the line and suggest the syntax", () => {
    const { diagnostics } = parse(
      "@route\n  param: t.Object({})\n  params t.Object({})\n  query:\n  load\np",
      "t.whip",
    );
    expect(diagnostics.map((d) => [d.code, d.span.start.line, d.message, d.suggestion])).toEqual([
      [
        "WHIP2008",
        2,
        "`param` is not a declaration here.",
        "Did you mean `params`? `@route` holds `params: t.Object(...)`, `query: t.Object(...)` and `load name = expression`.",
      ],
      ["WHIP2008", 3, "Expected `:` after `params`.", "Write `params: t.Object({ id: t.Integer() })`."],
      ["WHIP2008", 4, "`query` needs a `t` schema.", "Write `query: t.Object({ page: t.Optional(t.Integer()) })`."],
      ["WHIP2008", 5, "`load` needs a name.", "Write `load items = listItems()`."],
    ]);
  });

  test("a schema is written once", () => {
    const { file, diagnostics } = parse(
      "@route\n  query: t.Object({})\n  query: t.Object({ a: t.String() })\np",
      "t.whip",
    );
    expect(diagnostics.map((d) => [d.code, d.span.start.line, d.message])).toEqual([
      ["WHIP2008", 3, "`@route` has only one `query` schema."],
    ]);
    expect(file.route?.query?.schema.code).toBe("t.Object({})");
  });

  test("takes no argument and reports invalid code", () => {
    expect(errors("@route now\np")).toEqual(["WHIP2011 1:8"]);
    expect(errors("@route\n  load x = (1\np")).toEqual(["WHIP1004 2:12"]);
    expect(errors("@route\n  params: t.Object({ id: })\np")).toEqual(["WHIP2005 2:26"]);
  });

  test("order violations", () => {
    expect(errors("@server\n@route")).toEqual(["WHIP2002 2:1"]);
    expect(errors("@route\n@props")).toEqual(["WHIP2002 2:1"]);
    expect(errors("@route\n@route")).toEqual(["WHIP2002 2:1"]);
    expect(parse("@server\n@route\n  load x = 1", "t.whip").file.route).not.toBeNull();
    expect(parse("@route\n  load a = 1\n@route\n  load b = 2", "t.whip").file.route?.loads[0]?.name).toBe("a");
  });
});

describe("section order", () => {
  test("the full order is accepted", () => {
    const file = parseOk(
      '@import { x } from "./x"\n@props\n  a: string\n@route\n  load r = 1\n@server\n  state s = 1\n@client\n  state c = 2\n@style\n  p { }\np',
    );
    expect(
      [file.imports.length, file.props, file.route, file.server, file.client, file.style].map((v) => v !== null),
    ).toEqual([true, true, true, true, true, true]);
  });

  test("violations", () => {
    expect(errors("p\n@props\n  a: string")).toEqual(["WHIP2002 2:1"]);
    expect(errors("@props\n@import { a } from 'a'")).toEqual(["WHIP2002 2:1"]);
    expect(errors("@props\n@props")).toEqual(["WHIP2002 2:1"]);
    expect(errors("@style\n@client")).toEqual(["WHIP2002 2:1"]);
    expect(errors("@client\n@server")).toEqual(["WHIP2002 2:1"]);
    expect(errors("@style\n@style")).toEqual(["WHIP2002 2:1"]);
    expect(errors("p\n  @server")).toEqual(["WHIP2002 2:3"]);
  });

  test("an out-of-order section still fills an empty slot, a repeated one does not", () => {
    const { file } = parse("@client\n  state a = 1\n@server\n  state b = 2", "t.whip");
    expect(file.server?.declarations).toHaveLength(1);
    const repeated = parse("@props\n  a: string\n@props\n  b: string", "t.whip").file;
    expect(repeated.props?.props.map((p) => p.name)).toEqual(["a"]);
    const late = parse("p\n@style\n  a {}", "t.whip").file;
    expect(late.style).toBeNull();
  });
});
