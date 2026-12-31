import { describe, expect, test } from "bun:test";
import { Linter, type Rule } from "eslint";
import { parser } from "../src";
import { parseForESLint } from "../src/parser/parse";

const linter = new Linter();

function lint(code: string, rules: Linter.RulesRecord, extra: Linter.Config[] = []): Linter.LintMessage[] {
  return linter.verify(code, [{ files: ["**/*.whip"], languageOptions: { parser }, rules }, ...extra], "Test.whip");
}

function summary(messages: readonly Linter.LintMessage[]): string[] {
  return messages.map((m) => `${m.line}:${m.column}-${m.endLine ?? "?"}:${m.endColumn ?? "?"} ${m.ruleId ?? "fatal"}`);
}

describe("positions", () => {
  test("embedded expressions report at their .whip line and column", () => {
    const code = "@props\n  a: number\n\np {a == 1}\n.box(title={a != 2})";
    expect(summary(lint(code, { eqeqeq: "error" }))).toEqual(["4:6-4:8 eqeqeq", "5:15-5:17 eqeqeq"]);
  });

  test("multi-line code keeps its columns after the indentation is removed", () => {
    const code = "@let rows = [\n  { a: 1 },\n  { a: b == 2 },\n]\np {rows}";
    expect(summary(lint(code, { eqeqeq: "error", "no-undef": "error" }))).toEqual([
      "3:8-3:9 no-undef",
      "3:10-3:12 eqeqeq",
    ]);
  });

  test("statements in actions report inside the action body", () => {
    const code = "@server\n  guard check(ctx)\n  state n = 1\n  action go()\n    let x = 2\n    n = x\n\np {n}";
    const messages = lint(code, { "prefer-const": "error" });
    expect(summary(messages)).toEqual(["5:9-5:10 prefer-const"]);
  });

  test("autofixes of core rules edit the .whip source", () => {
    const code = "@server\n  guard check(ctx)\n  state n = 1\n  action go()\n    let x = 2\n    n = x\n\np {n}";
    const fixed = linter.verifyAndFix(
      code,
      [{ files: ["**/*.whip"], languageOptions: { parser }, rules: { "prefer-const": "error" } }],
      "Test.whip",
    );
    expect(fixed.output).toBe(code.replace("let x", "const x"));
  });
});

describe("scopes", () => {
  test("no-undef sees every binding the compiler provides", () => {
    const code = [
      '@import { format } from "./format"',
      "@props",
      "  items: string[]",
      "@server",
      "  guard check(ctx)",
      '  state q: t.String() = ""',
      "  load rows = list(q)",
      "  action save(id: t.Integer())",
      '    if (!id) return fail({ id: "Missing." })',
      '    dispatch("saved", id)',
      "@client",
      "  state open = false",
      "@let total = rows.length",
      "@for item, i in items key item",
      "  p {format(item)} {i} {total}",
      'button(type="button" on:click={save(1); open = !open; console.log($event)} disabled={pending(save)}) Save',
      "@if errors.id",
      "  p {errors.id}",
      "@component Row(label: string)",
      "  li {label}",
      'Row(label="x")',
      "@match q",
      '  @case "a"',
      "    @let inner = 1",
      "    p {inner}",
    ].join("\n");
    expect(
      summary(
        lint(code, { "no-undef": "error" }, [
          { languageOptions: { globals: { check: "readonly", console: "readonly", list: "readonly" } } },
        ]),
      ),
    ).toEqual([]);
  });

  test("no-undef reports unknown names, components included", () => {
    const code = 'p {nope}\nMissing(a={1})\nbutton(type="button" on:click={gone()}) Go';
    expect(summary(lint(code, { "no-undef": "error" }))).toEqual([
      "1:4-1:8 no-undef",
      "2:1-2:8 no-undef",
      "3:32-3:36 no-undef",
    ]);
  });

  test("loop and @let bindings stay inside their block", () => {
    const code = "@for item in items key item\n  @let x = item\n  p {x}\np {item} {x}";
    expect(
      summary(lint(code, { "no-undef": "error" }, [{ languageOptions: { globals: { items: "readonly" } } }])),
    ).toEqual(["4:4-4:8 no-undef", "4:11-4:12 no-undef"]);
  });

  test("compiler-proved names are not unused; genuinely unused ones are", () => {
    const code = [
      '@import { used, unused } from "./lib"',
      '@import Card from "./Card.whip"',
      "@props",
      "  title: string",
      "@server",
      "  guard used(ctx)",
      "  state page = 1",
      "  load rows = []",
      "  action next()",
      "    const spare = 1",
      "@client",
      "  state open = false",
      "@let unusedLet = 1",
      "@for item, index in [1] key item",
      "  Card",
      "@component Local(label: string, extra: number)",
      "  p {label}",
      'Local(label="x" extra={1})',
    ].join("\n");
    expect(summary(lint(code, { "no-unused-vars": "error" }))).toEqual([
      "1:17-1:23 no-unused-vars",
      "10:11-10:16 no-unused-vars",
      "13:6-13:15 no-unused-vars",
      "14:12-14:17 no-unused-vars",
      // A typed parameter includes its annotation, as in @typescript-eslint/parser.
      "16:33-16:46 no-unused-vars",
    ]);
  });

  test("getScope on a template node finds the scope of its block", () => {
    const seen: string[] = [];
    const rule: Rule.RuleModule = {
      meta: { type: "problem", schema: [] },
      create(context) {
        const variables = (node: Rule.Node): void => {
          seen.push(
            context.sourceCode
              .getScope(node)
              .variables.map((v) => v.name)
              .join(","),
          );
        };
        return { WhipFor: variables, WhipEventHandler: variables, WhipLocalComponent: variables };
      },
    };
    const config: Linter.Config = {
      files: ["**/*.whip"],
      languageOptions: { parser },
      plugins: { test: { rules: { scopes: rule } } },
      rules: { "test/scopes": "error" },
    };
    linter.verify(
      '@for item, i in items key item\n  p {i}\nbutton(type="button" on:click={go($event)}) Go\n@component Row(label: string)\n  p {label}',
      [config],
      "Test.whip",
    );
    // A function scope always has `arguments`.
    expect(seen).toEqual(["i", "$event", "arguments,label"]);
  });
});

describe("comments", () => {
  test("eslint-disable comments work in markup and in code", () => {
    const code =
      "@server\n  action go()\n    // eslint-disable-next-line eqeqeq\n    if (a == 1) b()\n\n// eslint-disable-next-line eqeqeq\np {a == 1}\np {b == 1}";
    expect(summary(lint(code, { eqeqeq: "error" }))).toEqual(["8:6-8:8 eqeqeq"]);
  });

  test("comments are sorted and do not overlap tokens", () => {
    const { ast } = parseForESLint("// one\n@server\n  action go()\n    // two\n    a()\n\np {a /* three */}");
    const comments = ast.comments as { value: string; range: [number, number] }[];
    expect(comments.map((c) => c.value.trim())).toEqual(["one", "two", "three"]);
    const tokens = ast.tokens as { range: [number, number] }[];
    for (let i = 1; i < tokens.length; i++) expect(tokens[i]!.range[0]).toBeGreaterThanOrEqual(tokens[i - 1]!.range[1]);
  });

  test("`//` inside text and strings is content, not a comment", () => {
    const { ast } = parseForESLint('p.\n  // not a comment\na(href="//example.com") x');
    expect(ast.comments).toEqual([]);
  });
});

describe("constructs", () => {
  const cases = [
    "p {({ a: 1 }).a}",
    "@for [a, b] in pairs key a\n  p {b}",
    "@for { id, name } in rows key id\n  p {name}",
    'button(type="button" on:click={await go(); x = 1}) Go',
    "@component Card(a: string)\n  p {await load(a)}\nCard(a={1})",
    '@server\n  guard await check(ctx)\n  load rows = await list()\n  action go()\n    await save()\n\np {rows}\nbutton(type="button" on:click={go()}) Go',
    "@props\n  a: string // the label\n  b: number = 1 // default\n\np {a}{b}",
    "@match kind\n  @default\n    p none",
    "@if a\n  @let x = 1\n  p {x}\n@else if b\n  p b\n@else\n  p c",
    "Card\n  @slot head\n    @let s = 1\n    p {s}",
    "@style scss\n  .a { // not a comment for eslint\n  }\np Hi",
    // A `children:` line (decision 0690) uses its imports and declares `children`; `@children expr` reads its value.
    '@import A from "./A.whip"\n@import B from "./B.whip"\n@props\n  children: A | B\n\n@for part in children\n  @children part.content',
  ];
  for (const code of cases) {
    test(JSON.stringify(code), () => {
      expect(summary(lint(code, { "no-unused-vars": "error" }))).toEqual([]);
    });
  }

  test("CRLF line endings keep columns", () => {
    expect(summary(lint("p\r\n  span {a == 1}\r\n", { eqeqeq: "error" }))).toEqual(["2:11-2:13 eqeqeq"]);
  });
});

describe("errors", () => {
  test("a Whippet error is a fatal parse error at its position", () => {
    const [message] = lint("p\n\tb", {});
    expect(message?.fatal).toBe(true);
    expect(message?.message).toContain("WHIP1001");
    expect([message?.line, message?.column]).toEqual([2, 1]);
  });
});

describe("tree", () => {
  test("every template node gets a range inside the file and a matching loc", () => {
    const code = [
      "@props",
      '  a: string = "x"',
      "@server",
      "  guard g(ctx)",
      '  state s: t.String() = ""',
      "  load l = f()",
      "  action act(id: t.Integer())",
      "    s = String(id)",
      "  action empty()",
      "@client",
      "  state c: number | null = null",
      "@style",
      "  p { color: red; }",
      "@doctype",
      "html",
      "  head",
      "    @whippetHead",
      "  body",
      '    .x#y(title="t {a}" {...a} .on={c} style:color={a} on:click={act(1)} bind:value={s} required) text {l}',
      "    | pipe {a}",
      "    @html a // Trusted.",
      "    @if c",
      "      p one",
      "    @else",
      "      p two",
      "    @for item in [1] key item",
      "      p {item}",
      "    @empty",
      "      p none",
      "    @match a",
      '      @case "x"',
      "        p x",
      "      @default",
      "        p other",
      "    Card(a={a})",
      "      @slot head",
      "        p slot",
      "      p default",
      "    @component Card(a: string)",
      "      @children",
      "      @render head",
    ].join("\n");
    const { ast, visitorKeys } = parseForESLint(code);
    const types = new Set<string>();
    const visit = (node: Record<string, unknown>, parent: [number, number]): void => {
      const range = node.range as [number, number];
      types.add(node.type as string);
      expect(range[0]).toBeGreaterThanOrEqual(parent[0]);
      expect(range[1]).toBeLessThanOrEqual(parent[1]);
      for (const key of visitorKeys[node.type as string] ?? []) {
        const value = node[key];
        for (const child of Array.isArray(value) ? value : [value]) {
          if (typeof child === "object" && child !== null && "type" in child)
            visit(child as Record<string, unknown>, range);
        }
      }
    };
    visit(ast, [0, code.length]);
    const whip = [...types].filter((t) => t.startsWith("Whip")).sort();
    expect(whip).toEqual(
      [
        "WhipAction",
        "WhipAttribute",
        "WhipBinding",
        "WhipChildren",
        "WhipClassToggle",
        "WhipClient",
        "WhipComponentCall",
        "WhipDoctype",
        "WhipElement",
        "WhipEventHandler",
        "WhipFor",
        "WhipGuard",
        "WhipHead",
        "WhipIf",
        "WhipIfBranch",
        "WhipLoad",
        "WhipLocalComponent",
        "WhipMatch",
        "WhipMatchCase",
        "WhipProp",
        "WhipProps",
        "WhipRawHtml",
        "WhipRender",
        "WhipServer",
        "WhipSlot",
        "WhipSpread",
        "WhipState",
        "WhipStyle",
        "WhipStyleProperty",
        "WhipTemplate",
        "WhipText",
      ].sort(),
    );
  });
});

describe("@markdown blocks", () => {
  test("expressions are linted at their .whip positions", () => {
    const code = "@props\n  a: number\n\n@markdown\n  # Title {a == 1}\n\n  Text {missing}";
    expect(summary(lint(code, { eqeqeq: "error", "no-undef": "error" }))).toEqual([
      "5:14-5:16 eqeqeq",
      "7:9-7:16 no-undef",
    ]);
  });

  test("the block is a WhipMarkdown node whose template ESLint visits", () => {
    const { visitorKeys } = parseForESLint("@markdown\n  Hi {name}");
    expect(visitorKeys.WhipMarkdown).toEqual(["content"]);
  });
});

describe("transitions", () => {
  test("transition:, in:, out: and animate:flip become nodes whose options are linted", () => {
    const code = [
      "@props",
      "  a: number",
      "  items: { id: number }[]",
      "",
      'p(transition:fade in:fly={{ y: a == 1 ? 8 : 16 }} out:css="toast") x',
      "ul",
      "  @for item in items key item.id",
      "    li(transition:slide animate:flip={{ duration: a }}) {item.id}",
    ].join("\n");
    expect(summary(lint(code, { eqeqeq: "error" }))).toEqual(["5:34-5:36 eqeqeq"]);
    const { ast } = parseForESLint(code);
    const types = JSON.stringify(ast, (key, value: unknown) => (key === "parent" ? undefined : value));
    for (const type of ["WhipTransition", "WhipAnimate"]) expect(types).toContain(`"type":"${type}"`);
  });
});
