/**
 * `@route` in the ESLint parser: its names are declared for scope rules, its code is linted at its `.whip`
 * positions, and the section appears as a `WhipRoute` node.
 */
import { describe, expect, test } from "bun:test";
import { Linter } from "eslint";
import { parser } from "../src";
import { parseForESLint } from "../src/parser/parse";

const linter = new Linter();

function lint(code: string, rules: Linter.RulesRecord): string[] {
  return linter
    .verify(code, [{ files: ["**/*.whip"], languageOptions: { parser }, rules }], "pages/Test.whip")
    .map((m) => `${String(m.line)}:${String(m.column)} ${m.ruleId ?? `fatal ${m.message}`}`);
}

describe("@route", () => {
  test("params, query, loads and the built-ins are defined for no-undef", () => {
    const code = [
      "@route",
      "  params: t.Object({ id: t.Integer() })",
      "  query: t.Object({ tab: t.Optional(t.String()) })",
      "  load user = params.id > 0 ? { id: params.id } : notFound()",
      '  load other = user.id === 2 ? redirect("/") : ctx',
      "",
      "p {user.id} {query.tab} {other}",
    ].join("\n");
    expect(lint(code, { "no-undef": "error", "no-unused-vars": "error" })).toEqual([]);
  });

  test("without schemas, params and query are still known; unknown names are reported", () => {
    const code = "@route\n  load a = params.x + query.y + nope\n\np {a}";
    expect(lint(code, { "no-undef": "error" })).toEqual(["2:33 no-undef"]);
  });

  test("code in the section reports at its position", () => {
    const code = "@route\n  params: t.Object({ id: t.Integer() })\n  load a = params.id == 1\n\np {a}";
    expect(lint(code, { eqeqeq: "error" })).toEqual(["3:22 eqeqeq"]);
  });

  test("the section is a WhipRoute node with its schemas and loads", () => {
    const { ast } = parseForESLint("@route\n  query: t.Object({})\n  load a = 1\n\np {a}", {
      filePath: "pages/Test.whip",
    });
    expect(ast).toMatchObject({ type: "Program" });
    expect(ast.body).toMatchObject([
      {
        type: "WhipRoute",
        params: null,
        query: { name: "query" },
        querySchema: { type: "CallExpression" },
        loads: [{ type: "WhipLoad" }],
      },
      { type: "WhipElement" },
    ]);
  });
});
