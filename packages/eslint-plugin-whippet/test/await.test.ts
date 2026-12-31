/**
 * `@await` in the ESLint parser (decision 0740): the loaded value and the error are declared for scope rules,
 * `defer` is a built-in of `@route`, code reports at its `.whip` positions, and the block is a `WhipAwait` node.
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

const PAGE = [
  "@route",
  "  load posts = defer(Promise.resolve([1]))",
  "  load page = { more: defer(Promise.resolve(2)) }",
  "",
  "@await posts",
  "  p {posts.length}",
  "@pending",
  "  p Loading",
  "@catch error",
  "  p {String(error)}",
  "@await page.more as more",
  "  p Not reading it",
  "@catch",
  "  p Failed",
].join("\n");

describe("@await", () => {
  test("names are declared; a block that does not read its value is no unused variable", () => {
    expect(lint(PAGE, { "no-undef": "error", "no-unused-vars": "error" })).toEqual([]);
  });

  test("unknown names and code problems report at their position", () => {
    const code = "@route\n  load a = defer(1)\n\n@await a\n  p {a == 1} {nope}";
    expect(lint(code, { "no-undef": "error", eqeqeq: "error" })).toEqual(["5:8 eqeqeq", "5:15 no-undef"]);
  });

  test("a WhipAwait node with its parts inside its range", () => {
    const { ast, visitorKeys } = parseForESLint(PAGE, { filePath: "pages/Test.whip" });
    const found: Record<string, unknown>[] = [];
    const visit = (node: Record<string, unknown>): void => {
      if (node.type === "WhipAwait") found.push(node);
      for (const key of visitorKeys[node.type as string] ?? []) {
        const value = node[key];
        for (const child of Array.isArray(value) ? value : [value]) {
          if (typeof child === "object" && child !== null && "type" in child) visit(child as Record<string, unknown>);
        }
      }
    };
    visit(ast as unknown as Record<string, unknown>);
    expect(found).toHaveLength(2);
    const [first, second] = found;
    expect((first?.name as { name: string } | null)?.name).toBe("posts");
    expect((first?.error as { name: string } | null)?.name).toBe("error");
    expect((first?.pending as unknown[]).length).toBe(1);
    expect((second?.name as { name: string } | null)?.name).toBe("more");
    expect(second?.error).toBeNull();
    expect(second?.pending).toBeNull();
  });
});
