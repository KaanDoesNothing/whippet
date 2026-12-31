/**
 * The `fetch` line (decision 0500) in the ESLint parser: a `WhipFetch` node that declares its name, so the
 * template's reads resolve, and whose URL and options are linted like any expression.
 */
import { describe, expect, test } from "bun:test";
import { parseForESLint } from "../src/parser/parse";

const SOURCE = `@import type { Post } from "./post"

@client
  state page = 1
  fetch posts: Post[] = \`/api/posts?page=\${page}\`, { lazy: true }

p {posts.pending}
`;

describe("fetch", () => {
  test("becomes a WhipFetch node with its type, URL and options", () => {
    const { ast, visitorKeys } = parseForESLint(SOURCE, { filePath: "Posts.whip" });
    expect(visitorKeys.WhipFetch).toEqual(["id", "typeAnnotation", "url", "options"]);
    const types: string[] = [];
    const visit = (node: Record<string, unknown>): void => {
      const type = String(node.type);
      types.push(type);
      for (const key of visitorKeys[type] ?? []) {
        const value = node[key];
        for (const child of Array.isArray(value) ? value : [value]) {
          // Every child listed in the visitor keys is a node.
          if (typeof child === "object" && child !== null && "type" in child) visit(child as Record<string, unknown>);
        }
      }
    };
    // The program is a node.
    visit(ast);
    const at = types.indexOf("WhipFetch");
    expect(at).toBeGreaterThan(-1);
    expect(types.slice(at, at + 2)).toEqual(["WhipFetch", "Identifier"]);
    expect(types.slice(at)).toContain("TSArrayType");
    expect(types.slice(at)).toContain("TemplateLiteral");
    expect(types.slice(at)).toContain("ObjectExpression");
  });

  test("the name is a declared variable that the template reads", () => {
    const { scopeManager } = parseForESLint(SOURCE, { filePath: "Posts.whip" });
    const names = scopeManager.scopes.flatMap((scope) => scope.variables.map((variable) => variable.name));
    expect(names).toContain("posts");
    const posts = scopeManager.scopes.flatMap((scope) => scope.variables).find((variable) => variable.name === "posts");
    expect(posts?.references.length).toBeGreaterThan(0);
  });
});
