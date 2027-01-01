/**
 * The mapping table of shadow TypeScript: every mapped range stands for the right `.whip` text, and lookups
 * clamp to the mapping that holds the start.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { declaration, mapShadowOffset, mapShadowRange, shadow, type ShadowMapping } from "../../src/compiler/index";
import { parse } from "../../src/compiler/parser";

const ADMIN = join(import.meta.dir, "../../../../examples/admin/views");
const ADMIN_FILES = [
  ...readdirSync(ADMIN).filter((name) => name.endsWith(".whip")),
  ...readdirSync(join(ADMIN, "components")).map((name) => `components/${name}`),
];

function shadowOf(source: string, filename = "Test.whip") {
  return shadow(parse(source, filename).file, source, { filename });
}

function mapping(fields: Partial<ShadowMapping> & Pick<ShadowMapping, "shadowStart" | "shadowEnd">): ShadowMapping {
  return { sourceStart: 0, sourceEnd: 0, role: { kind: "code" }, ...fields };
}

describe("mapped ranges", () => {
  test.each(ADMIN_FILES)("%s: one-to-one ranges hold the same text in both files", (name) => {
    const source = readFileSync(join(ADMIN, name), "utf8");
    const { code, mappings } = shadowOf(source, name);
    expect(mappings.length).toBeGreaterThan(0);
    let previous = 0;
    for (const m of mappings) {
      expect(m.shadowStart).toBeGreaterThanOrEqual(previous);
      previous = m.shadowStart;
      if (m.shadowEnd - m.shadowStart !== m.sourceEnd - m.sourceStart) continue;
      expect(code.slice(m.shadowStart, m.shadowEnd)).toBe(source.slice(m.sourceStart, m.sourceEnd));
    }
  });

  test("an expression maps back to its exact place", () => {
    const source = "@props\n  user: { name: string }\n\nh1 Hello {user.name}";
    const { code, mappings } = shadowOf(source);
    const at = code.lastIndexOf("user.name");
    expect(mapShadowRange(mappings, at, at + 9)).toMatchObject({
      start: source.indexOf("user.name"),
      end: source.length - 1,
    });
    expect(mapShadowOffset(mappings, at + 5)).toBe(source.indexOf("name}"));
  });

  test("multi-line code maps line by line, indentation included", () => {
    const source = "@let items = [\n  1,\n  2,\n]\np {items}";
    const { code, mappings } = shadowOf(source);
    const two = code.indexOf("2,");
    expect(mapShadowOffset(mappings, two)).toBe(source.indexOf("2,"));
  });

  test("a component call's braces map to the component name", () => {
    const source = '@import Card from "./Card.whip"\n\nCard(title="x")';
    const { code, mappings } = shadowOf(source);
    const open = code.indexOf("{", code.indexOf("$$props(Card"));
    const close = code.indexOf("}", open);
    const range = mapShadowRange(mappings, open, close + 1);
    expect(range).toMatchObject({ start: source.indexOf("Card("), end: source.indexOf("Card(") + 4 });
    expect(range?.mapping.role).toEqual({ kind: "props", component: "Card" });
  });

  test("quoted prop names map to the attribute name", () => {
    const source = '@import Card from "./Card.whip"\n\nCard(aria-label="x" {title})';
    const { code, mappings } = shadowOf(source);
    const key = code.indexOf('"aria-label"');
    expect(mapShadowRange(mappings, key, key + 12)).toMatchObject({
      start: source.indexOf("aria-label"),
      end: source.indexOf("aria-label") + 10,
    });
    const shorthand = code.indexOf("title:");
    expect(mapShadowOffset(mappings, shorthand)).toBe(source.indexOf("title}"));
  });

  test("scaffold has no source position", () => {
    const { mappings } = shadowOf("p Hi");
    expect(mapShadowOffset(mappings, 0)).toBeNull();
    expect(mapShadowRange(mappings, 0, 5)).toBeNull();
  });
});

describe("mapShadowRange", () => {
  const linear = mapping({ shadowStart: 10, shadowEnd: 20, sourceStart: 100, sourceEnd: 110 });
  const name = mapping({ shadowStart: 30, shadowEnd: 31, sourceStart: 200, sourceEnd: 205 });
  const later = mapping({ shadowStart: 40, shadowEnd: 45, sourceStart: 50, sourceEnd: 55 });
  const empty = mapping({ shadowStart: 60, shadowEnd: 60, sourceStart: 300, sourceEnd: 300 });
  const all = [linear, name, later, empty];

  test("maps inside one-to-one mappings character by character", () => {
    expect(mapShadowRange(all, 12, 15)).toEqual({ start: 102, end: 105, mapping: linear });
  });

  test("maps any position of a non-linear mapping to its whole range", () => {
    expect(mapShadowRange(all, 30, 31)).toEqual({ start: 200, end: 205, mapping: name });
  });

  test("an end in scaffold or behind the start is clamped to the first mapping", () => {
    expect(mapShadowRange(all, 18, 25)).toEqual({ start: 108, end: 110, mapping: linear });
    expect(mapShadowRange(all, 12, 42)).toEqual({ start: 102, end: 110, mapping: linear });
    expect(mapShadowRange(all, 30, 35)).toEqual({ start: 200, end: 205, mapping: name });
  });

  test("an end in a later mapping extends the range", () => {
    expect(mapShadowRange(all, 12, 31)).toEqual({ start: 102, end: 205, mapping: linear });
  });

  test("an empty range maps to a point", () => {
    expect(mapShadowRange(all, 14, 14)).toEqual({ start: 104, end: 104, mapping: linear });
    expect(mapShadowRange(all, 60, 60)).toEqual({ start: 300, end: 300, mapping: empty });
  });

  test("positions between mappings are unmapped", () => {
    expect(mapShadowOffset(all, 25)).toBeNull();
    expect(mapShadowOffset(all, 5)).toBeNull();
    expect(mapShadowOffset([], 5)).toBeNull();
  });
});

describe("declaration", () => {
  const of = (source: string): string => declaration(parse(source, "X.whip").file, { filename: "views/X.whip" });

  test("props with defaults are optional", () => {
    expect(of('@import type { User } from "../db"\n\n@props\n  user: User\n  title: string = "x"\n\np')).toBe(
      [
        "// Generated by whippet types from views/X.whip. Do not edit.",
        'import type { User } from "../db";',
        'import type { Component as $$Component } from "whippet-lang";',
        "declare const $$default: $$Component<{",
        "  readonly user: User;",
        "  readonly title?: string;",
        "}> & { readonly $$slots?: (name: never) => void };",
        "export default $$default;",
        "",
      ].join("\n"),
    );
  });

  test("a component without props takes none", () => {
    expect(of("p Hi")).toContain(
      "declare const $$default: $$Component<Record<string, never>> & { readonly $$slots?: (name: never) => void };",
    );
  });

  test("imports keep a semicolon they already have", () => {
    expect(of('@import { a } from "./a";\n\np {a}')).toContain('import { a } from "./a";\nimport type');
  });
});

describe("shadow", () => {
  test("is deterministic and starts with a header naming the file", () => {
    const source = readFileSync(join(ADMIN, "Users.whip"), "utf8");
    const first = shadowOf(source, "views/Users.whip");
    expect(shadowOf(source, "views/Users.whip")).toEqual(first);
    expect(first.code).toStartWith("// Shadow TypeScript for views/Users.whip");
  });

  test("never throws on files with parse errors", () => {
    for (const source of [
      "p {",
      "@for in\n  p",
      "@match\n  @case\n",
      "Card(",
      "@component (\n  p",
      "@server\n  state",
    ]) {
      expect(() => shadowOf(source)).not.toThrow();
    }
  });
});
