/** The `refresh every` line (decision 0535) in the ESLint parser: a `WhipRefresh` node with its seconds, no code. */
import { describe, expect, test } from "bun:test";
import { parseForESLint } from "../src/parser/parse";

describe("refresh", () => {
  test("becomes a WhipRefresh node with the interval in seconds", () => {
    const { ast, visitorKeys } = parseForESLint("@server\n  refresh every 5m\n  state n = 0\n\np {n}\n", {
      filePath: "Clock.whip",
    });
    expect(visitorKeys.WhipRefresh).toEqual([]);
    const found: unknown[] = [];
    const visit = (node: Record<string, unknown>): void => {
      const type = String(node.type);
      if (type === "WhipRefresh") found.push(node.seconds);
      for (const key of visitorKeys[type] ?? []) {
        const value = node[key];
        for (const child of Array.isArray(value) ? value : [value]) {
          // Every child listed in the visitor keys is a node.
          if (typeof child === "object" && child !== null && "type" in child) visit(child as Record<string, unknown>);
        }
      }
    };
    visit(ast);
    expect(found).toEqual([300]);
  });
});
