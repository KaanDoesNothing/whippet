/**
 * Scope analysis on the oxc syntax tree (decision 0171): free names and how they are used, with every way
 * JavaScript declares a local.
 */
import { describe, expect, test } from "bun:test";
import { actionCall, bindingPath, pendingCall } from "../../src/compiler/live/markup";
import { freeReferences, patternNames } from "../../src/compiler/live/scope";
import { eachChild, importNames, isNode, parseCode, type TreeKind } from "../../src/compiler/ts";
import { code } from "../codegen/build";

function free(source: string, kind: TreeKind = "statements", bound: string[] = []): string[] {
  const tree = parseCode(source, kind);
  if (tree === null) throw new Error(`does not parse: ${source}`);
  return freeReferences(tree, bound).map(
    (ref) =>
      `${ref.name}${ref.write === null ? "" : `:${ref.write}`}${ref.shorthand ? ":short" : ""}${ref.called ? ":call" : ""}`,
  );
}

describe("free references", () => {
  test("reads, writes, mutations and calls", () => {
    expect(free("q = page + 1; form.name = x; list.push(a); count++; delete form.extra")).toEqual([
      "q:assign",
      "page",
      "form:mutate",
      "x",
      "list:call",
      "a",
      "count:assign",
      "form:mutate",
    ]);
  });

  test("shorthand properties keep their key", () => {
    expect(free("({ q } = obj); f({ page }); ({ r = 1 } = o)")).toEqual([
      "q:assign:short",
      "obj",
      "f:call",
      "page:short",
      "r:assign:short",
      "o",
    ]);
  });

  test("locals hide outer names in their scope only", () => {
    expect(free("const page = 1; page; { let q = 2; q } q")).toEqual(["q"]);
    expect(free("if (a) { const page = 2 } page")).toEqual(["a", "page"]);
    expect(free("{ var v = 1 } v")).toEqual([]);
    expect(free("function f(page) { return page + other } page")).toEqual(["other", "page"]);
    expect(free("g(); function g() {}")).toEqual([]);
    expect(free("try { x } catch (page) { page } finally { page }")).toEqual(["x", "page"]);
    expect(free("for (const item of items) item; item")).toEqual(["items", "item"]);
    expect(free("for (let i = 0; i < n; i++) i; i")).toEqual(["n", "i"]);
    expect(free("for (page of pages) {}")).toEqual(["page:assign", "pages"]);
    expect(free("for (const key in obj) key")).toEqual(["obj"]);
    expect(free("switch (k) { case 1: const page = 2; page; break; default: page } page")).toEqual(["k", "page"]);
    expect(free("const f = function self() { self(); x }")).toEqual(["x"]);
    expect(free("const C = class Inner { m() { Inner; y } }; Inner")).toEqual(["y", "Inner"]);
    expect(free("class D extends Base { static { z } [key] = 1; #p = w }")).toEqual(["Base", "z", "key", "w"]);
    expect(free("label: for (;;) { break label; continue label }")).toEqual([]);
    expect(free("(a = page) => a", "expression")).toEqual(["page"]);
    expect(free("const { a, b: [c] = d, ...rest } = e; a + c + rest")).toEqual(["d", "e"]);
    expect(free("enum E { A } E")).toEqual([]);
  });

  test("bound names are declared around the piece", () => {
    expect(free("page = target", "statements", ["target"])).toEqual(["page:assign"]);
  });

  test("types are never references", () => {
    expect(free("const x: Page = y as Form; z!; w satisfies Q; <T>v; f<G>(u)")).toEqual([
      "y",
      "z",
      "w",
      "v",
      "f:call",
      "u",
    ]);
    expect(free("type Page = { q: Form }; interface I { page: Page }")).toEqual([]);
  });

  test("member names, keys, meta properties and this are not references", () => {
    expect(free("a.page; ({ page: 1, [k]: 2, m() { this.q } }); import.meta.url; new.target", "statements")).toEqual([
      "a",
      "k",
    ]);
    expect(free("a?.b.c(); (x as Y).z()")).toEqual(["a:call", "x:call"]);
    expect(free("a[i] = 1; (b as C).d = 2; obj.f()[g] = 3")).toEqual(["a:mutate", "i", "b:mutate", "obj:call", "g"]);
    expect(free("delete x")).toEqual(["x"]);
  });

  test("pattern names", () => {
    const pattern = parseCode("{ id, tags: [first, ...more], extra = 1 }", "pattern");
    expect(pattern === null ? [] : patternNames(pattern)).toEqual(["id", "first", "more", "extra"]);
  });
});

describe("the syntax tree helpers", () => {
  test("offsets refer to the piece", () => {
    const tree = parseCode("edit(user.id)", "expression");
    expect(tree?.type).toBe("CallExpression");
    expect([tree?.start, tree?.end]).toEqual([0, 13]);
    const keys: string[] = [];
    eachChild(tree ?? { type: "x", start: 0, end: 0 }, (_child, key) => keys.push(key));
    expect(keys).toEqual(["callee", "arguments"]);
    expect(isNode(null)).toBe(false);
  });

  test("invalid code has no tree", () => {
    expect(parseCode("a +", "expression")).toBeNull();
  });

  test("import names", () => {
    expect(importNames('import Card, { type User, date as d } from "./x"')).toEqual(["Card", "d"]);
    expect(importNames('import * as db from "./db"')).toEqual(["db"]);
    expect(importNames('import type { User } from "./db"')).toEqual([]);
    expect(importNames("const x = 1")).toEqual([]);
  });
});

describe("markup forms", () => {
  test("an action call", () => {
    expect(actionCall(code("edit(user.id, 2)"))).toEqual({
      action: "edit",
      start: 0,
      end: 4,
      args: [
        { start: 5, end: 12 },
        { start: 14, end: 15 },
      ],
    });
    for (const other of ["a(); b()", "a?.()", "o.a()", "a(...xs)", "x = 1", "a"]) {
      expect(actionCall(code(other))).toBeNull();
    }
  });

  test("a whole-value pending()", () => {
    expect(pendingCall(code("pending()"))).toEqual({ action: null, invalid: false });
    expect(pendingCall(code("pending(save)"))).toEqual({ action: { name: "save", start: 8, end: 12 }, invalid: false });
    // With arguments it asks about one call (decision 0531): browser code, not the `data-w-pending` form.
    expect(pendingCall(code("pending(a, b)"))).toBeNull();
    expect(pendingCall(code("pending(1)"))?.invalid).toBe(true);
    expect(pendingCall(code("pending(save) || busy"))).toBeNull();
    expect(pendingCall(code("busy"))).toBeNull();
    expect(pendingCall(code("notpending()"))).toBeNull();
  });

  test("binding paths", () => {
    expect(bindingPath(code("q"))).toEqual(["q"]);
    expect(bindingPath(code("form.address.city"))).toEqual(["form", "address", "city"]);
    expect(bindingPath(code("form[key]"))).toBeNull();
    expect(bindingPath(code("form?.name"))).toBeNull();
    expect(bindingPath(code("get().name"))).toBeNull();
  });
});
