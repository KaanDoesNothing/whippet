/**
 * The `listen` line (decision 0420) in the ESLint parser: a `WhipListen` node whose expression is linted like any
 * other, and which does not count as a guard for `require-guard`.
 */
import { describe, expect, test } from "bun:test";
import { parseForESLint } from "../src/parser/parse";

const SOURCE = `@server
  listen \`orders:\${ctx.user}\`
  state n = 0

  action add()
    n += 1

button(on:click={add()}) {n}
`;

describe("listen", () => {
  test("becomes a WhipListen node with the topic expression", () => {
    const { ast, visitorKeys } = parseForESLint(SOURCE, { filePath: "Orders.whip" });
    expect(visitorKeys.WhipListen).toEqual(["expression"]);
    const found: string[] = [];
    const visit = (node: Record<string, unknown>, inListen: boolean): void => {
      const type = String(node.type);
      if (type === "WhipListen" || inListen) found.push(type);
      for (const key of visitorKeys[type] ?? []) {
        const value = node[key];
        for (const child of Array.isArray(value) ? value : [value]) {
          if (typeof child === "object" && child !== null && "type" in child) {
            // Every child listed in the visitor keys is a node.
            visit(child as Record<string, unknown>, inListen || type === "WhipListen");
          }
        }
      }
    };
    // The program is a node.
    visit(ast, false);
    expect(found.slice(0, 2)).toEqual(["WhipListen", "TemplateLiteral"]);
  });
});
