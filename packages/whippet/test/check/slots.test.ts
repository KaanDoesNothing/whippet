/**
 * Slot names checked across files (WHIP3003, decision 0851): a caller's `@slot` must name a slot the component
 * writes with `@render`, in imported `.whip` components, local components and the `.d.whip.ts` declaration.
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { check } from "../../src/check/index";
import { parse } from "../../src/compiler/parser";
import { renderedSlots } from "../../src/compiler/props";
import { declaration } from "../../src/compiler/shadow/declaration";
import { OPTIONS, PACKAGE_ENTRY, problems, project, TYPE_CHECK_TIMEOUT } from "./helpers";

setDefaultTimeout(TYPE_CHECK_TIMEOUT);

const CARD = `@props
  title: string

section
  h2 {title}
  @children
  footer
    @render footer
    @if true
      @render actions
`;

/** Passes its own `extra` slot on to Card's footer. */
const PANEL = `@import Card from "./Card.whip"

Card(title="Panel")
  @slot footer
    @render extra
`;

const PLAIN = `p Plain
`;

/** A compound component: Item is a part, whose slots Menu reads itself (decision 0690). */
const ITEM = `@props
  value: string
`;

const MENU = `@import Item from "./Item.whip"

@props
  children: Item

ul
  @for part in children
    li {part.props.value}
`;

const without9001 = (lines: readonly string[]): string[] => lines.filter((line) => !line.includes("WHIP9001"));

describe("renderedSlots", () => {
  test("finds @render anywhere in the markup but inside local components", () => {
    const { file } = parse(
      `${CARD}\n@component Inner()\n  @render own\n\nCard(title="x")\n  @slot footer\n    @render passed\n`,
      "Card.whip",
    );
    expect(renderedSlots(file.body).sort()).toEqual(["actions", "footer", "passed"]);
  });

  test("the declaration lists the slot names, or none", () => {
    expect(declaration(parse(CARD, "Card.whip").file, { filename: "Card.whip" })).toContain(
      '& { readonly $$slots?: (name: "footer" | "actions") => void };',
    );
    expect(declaration(parse(PLAIN, "Plain.whip").file, { filename: "Plain.whip" })).toContain(
      "& { readonly $$slots?: (name: never) => void };",
    );
  });
});

describe("whippet check", () => {
  test("a slot the component does not render is WHIP3003 at its name, with the closest name", () => {
    const dir = project({
      "Card.whip": CARD,
      "Panel.whip": PANEL,
      "Plain.whip": PLAIN,
      "Right.whip": `@import Card from "./Card.whip"\n@import Panel from "./Panel.whip"\n\nCard(title="A")\n  @slot footer\n    | F\n  @slot actions\n    | A\nPanel\n  @slot extra\n    | E\n`,
      "Wrong.whip": `@import Card from "./Card.whip"\n@import Panel from "./Panel.whip"\n@import Plain from "./Plain.whip"\n\nCard(title="A")\n  @slot footr\n    | F\n  @slot header\n    | H\nPanel\n  @slot footer\n    | P\nPlain\n  @slot  aside\n    | X\n`,
    });
    expect(without9001(problems(dir))).toEqual([
      'Wrong.whip WHIP3003 6:9 Card has no slot named "footr". It renders "footer", "actions".',
      'Wrong.whip WHIP3003 8:9 Card has no slot named "header". It renders "footer", "actions".',
      'Wrong.whip WHIP3003 11:9 Panel has no slot named "footer". It renders "extra".',
      'Wrong.whip WHIP3003 14:10 Plain has no slot named "aside". It renders no named slot.',
    ]);
    const result = check({ cwd: dir, paths: [] });
    const wrong = result.files.find((file) => file.path.endsWith("/Wrong.whip"));
    const found = (wrong?.diagnostics ?? []).filter((d) => d.code === "WHIP3003");
    expect(found.map((d) => d.severity)).toEqual(["error", "error", "error", "error"]);
    expect(found.map((d) => d.suggestion)).toEqual([
      'Did you mean "footer"?',
      "Use one of its slots, or add `@render header` to Card.",
      "Use one of its slots, or add `@render footer` to Panel.",
      "Add `@render aside` to Plain, or pass the content as its default content.",
    ]);
    // The span is the name itself, so the code frame points at it.
    expect(found[0]?.span.end.column).toBe(14);
  });

  test("local components have their own slots", () => {
    const dir = project({
      "Test.whip": `@component Box()\n  div\n    @render top\n\nBox\n  @slot top\n    | T\nBox\n  @slot tpo\n    | X\n`,
    });
    expect(without9001(problems(dir))).toEqual([
      'Test.whip WHIP3003 9:9 Box has no slot named "tpo". It renders "top".',
    ]);
  });

  test("a part's slots are its parent's to read; the same component elsewhere is checked", () => {
    const dir = project({
      "Item.whip": ITEM,
      "Menu.whip": MENU,
      "Caller.whip": `@import Menu from "./Menu.whip"\n@import Item from "./Item.whip"\n\nMenu\n  Item(value="a")\n    @slot icon\n      | I\nItem(value="b")\n  @slot icon\n    | I\n`,
    });
    expect(without9001(problems(dir))).toEqual([
      'Caller.whip WHIP3003 9:9 Item has no slot named "icon". It renders no named slot.',
    ]);
  });

  test("a component written in TypeScript takes any slot name", () => {
    const dir = project(
      {
        "box.ts": `import type { Component } from "whippet-lang";\nexport declare const Box: Component<Record<string, never>>;\n`,
        "Test.whip": `@import { Box } from "./box"\n\nBox\n  @slot anything\n    | A\n`,
      },
      { ...OPTIONS, paths: { "whippet-lang": [PACKAGE_ENTRY] } },
    );
    expect(without9001(problems(dir))).toEqual([]);
  });
});
