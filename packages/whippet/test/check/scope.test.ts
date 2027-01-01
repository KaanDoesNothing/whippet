/**
 * Every embedded expression is checked in its real scope: imports, props with defaults, `@let`, loop
 * variables, `@if` and `@match` narrowing, `@component` parameters, content passed to components, and the
 * `@server` and `@client` names.
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { check } from "../../src/check/index";
import { project, typeProblems, TYPE_CHECK_TIMEOUT } from "./helpers";

setDefaultTimeout(TYPE_CHECK_TIMEOUT);

const STAT_TILE = `@props
  label: string
  value: string
  href: string | null = null

span {label}
`;

const USER = `export interface User { readonly id: number; readonly name: string }
export const users: readonly User[] = [];
export function greet(user: User): string { return user.name; }
`;

describe("props", () => {
  test("are in scope with their types", () => {
    expect(typeProblems("@props\n  name: string\n\np {name.toUpperCase()} {name.nope}")).toEqual([
      "WHIP5001 4:30 Property 'nope' does not exist on type 'string'. (TS2339)",
    ]);
  });

  test("defaults are checked against the prop type", () => {
    expect(typeProblems('@props\n  count: number = "many"\n\np {count}')).toEqual([
      "WHIP5001 2:3 Type 'string' is not assignable to type 'number'. (TS2322)",
    ]);
  });

  test("an unknown name is reported where it is used", () => {
    expect(typeProblems("p Hello {nmae}")).toEqual(["WHIP5001 1:10 Cannot find name 'nmae'. (TS2304)"]);
  });

  test("an unknown name suggests a declared one, or where to declare it (first hour, decision 0875)", () => {
    const dir = project({
      "Typo.whip": "@props\n  name: string\n\np Hello {nmae}",
      "Missing.whip": "h1 Count {count}",
      // `open` without `@client` is window.open, so TypeScript reports an assignment to a function.
      "Global.whip": "button(on:click={open = !open}) Menu",
    });
    const result = check({ cwd: dir, paths: [] });
    const suggestions = new Map(
      result.files.map((file) => [file.path.split("/").at(-1) ?? "", file.diagnostics.map((d) => d.suggestion)]),
    );
    expect(suggestions.get("Typo.whip")).toEqual(['Did you mean "name"?']);
    expect(suggestions.get("Missing.whip")).toEqual([
      "Declare `count` before using it: in `@props`, as `load count = ...` under `@route`, as `state count = ...` " +
        "under `@client` or `@server`, or with `@import`.",
    ]);
    expect(suggestions.get("Global.whip")).toEqual([
      "This template does not declare `open`, so this is the browser's global `open`. " +
        "Declare it as `state open = ...` under `@client`.",
    ]);
  });

  test("imports are in scope", () => {
    expect(
      typeProblems('@import { users, greet } from "./user"\n\n@for u in users key u.id\n  p {greet(u)}', {
        "user.ts": USER,
      }),
    ).toEqual([]);
  });
});

describe("@let", () => {
  test("is visible after it, with the type of its value", () => {
    expect(typeProblems("@let total = 1 + 2\np {total.toFixed(2)} {total.length}")).toEqual([
      "WHIP5001 2:29 Property 'length' does not exist on type 'number'. (TS2339)",
    ]);
  });

  test("is not visible before it", () => {
    expect(typeProblems("p {later}\n@let later = 1")).toEqual([
      "WHIP5001 1:4 Block-scoped variable 'later' used before its declaration. (TS2448)",
      "WHIP5001 1:4 Variable 'later' is used before being assigned. (TS2454)",
    ]);
  });
});

describe("@for", () => {
  const source = (body: string): string =>
    `@import { users } from "./user"\n\n@for user, i in users key user.id\n  p {i.toFixed()} ${body}`;

  test("item and index have their types", () => {
    expect(typeProblems(source("{user.nmae}"), { "user.ts": USER })).toEqual([
      "WHIP5001 4:25 Property 'nmae' does not exist on type 'User'. (TS2339)",
    ]);
  });

  test("loop variables end with the loop", () => {
    expect(typeProblems(`${source("{user.name}")}\np {user}`, { "user.ts": USER })).toEqual([
      "WHIP5001 5:4 Cannot find name 'user'. Did you mean 'users'? (TS2552)",
    ]);
  });

  test("the key and the iterable are checked", () => {
    expect(
      typeProblems('@import { users } from "./user"\n\n@for u in userz key u.ids\n  p', { "user.ts": USER }),
    ).toEqual(["WHIP5001 3:11 Cannot find name 'userz'. Did you mean 'users'? (TS2552)"]);
  });

  test("destructuring and @empty work", () => {
    const body = '@for { id, name } in [{ id: 1, name: "a" }] key id\n  p {name}\n@empty\n  p {id}';
    expect(typeProblems(body)).toEqual(["WHIP5001 4:6 Cannot find name 'id'. (TS2304)"]);
  });
});

describe("@if", () => {
  test("narrows in its branch", () => {
    const body =
      '@import type { User } from "./user"\n\n@props\n  user: User | null\n\n@if user\n  p {user.name}\n@else\n  p {user.name}';
    expect(typeProblems(body, { "user.ts": USER })).toEqual(["WHIP5001 9:6 'user' is possibly 'null'. (TS18047)"]);
  });
});

describe("@match", () => {
  const props = '@props\n  shape: { kind: "circle", radius: number } | { kind: "square", side: number }\n\n';

  test("narrows each case", () => {
    const body = `${props}@match shape.kind\n  @case "circle"\n    p {shape.radius}\n  @case "square"\n    p {shape.radius}`;
    expect(typeProblems(body)).toEqual([
      "WHIP5001 8:14 Property 'radius' does not exist on type '{ kind: \"square\"; side: number; }'. (TS2339)",
    ]);
  });

  test("a missing case of a union is WHIP3002 at the subject", () => {
    const body = `${props}@match shape.kind\n  @case "circle"\n    p Circle`;
    expect(typeProblems(body)).toEqual(['WHIP3002 4:8 This @match does not handle "square".']);
  });

  test("@default handles the rest", () => {
    expect(typeProblems(`${props}@match shape.kind\n  @case "circle"\n    p Circle\n  @default\n    p Other`)).toEqual(
      [],
    );
  });

  test("a wide type needs no case per value", () => {
    expect(typeProblems('@props\n  name: string\n\n@match name\n  @case "a"\n    p A')).toEqual([]);
  });

  test("a computed subject is checked through a temporary", () => {
    const body = '@props\n  flag: boolean\n\n@match String(flag) === "true"\n  @case true\n    p Yes';
    expect(typeProblems(body)).toEqual(["WHIP3002 4:8 This @match does not handle false."]);
  });

  test("a case that cannot match is reported", () => {
    const body = `${props}@match shape.kind\n  @case "triangle"\n    p T\n  @default\n    p Other`;
    expect(typeProblems(body)).toEqual([
      'WHIP5001 5:9 Type \'"triangle"\' is not comparable to type \'"circle" | "square"\'. (TS2678)',
    ]);
  });
});

describe("component calls", () => {
  test("props are checked against the component's props", () => {
    const body = '@import StatTile from "./StatTile.whip"\n\nStatTile(label={1} value="x" href="/a")';
    expect(typeProblems(body, { "StatTile.whip": STAT_TILE })).toEqual([
      "WHIP5001 3:10 Type 'number' is not assignable to type 'string'. (TS2322)",
    ]);
  });

  test("literal values keep literal types", () => {
    const badge = '@props\n  status: "paid" | "pending"\n\nspan {status}';
    const body = '@import Badge from "./Badge.whip"\n\nBadge(status="paid")\nBadge(status="lost")';
    expect(typeProblems(body, { "Badge.whip": badge })).toEqual([
      'WHIP5001 4:7 Type \'"lost"\' is not assignable to type \'"paid" | "pending"\'. (TS2322)',
    ]);
  });

  test("interpolated text, spreads, shorthand and bare props", () => {
    const toggle = "@props\n  on: boolean\n  label: string\n\nspan {label}";
    const body =
      '@import Toggle from "./Toggle.whip"\n\n@let label = "x"\n@let rest = { on: true }\n' +
      'Toggle(on label="Hi {label}")\nToggle({label} {...rest})\nToggle({...rest} label="{nope}")';
    expect(typeProblems(body, { "Toggle.whip": toggle })).toEqual(["WHIP5001 7:26 Cannot find name 'nope'. (TS2304)"]);
  });

  test("missing props are reported at the component name", () => {
    const body = '@import StatTile from "./StatTile.whip"\n\n.tiles\n  StatTile';
    expect(typeProblems(body, { "StatTile.whip": STAT_TILE })).toEqual([
      'WHIP5003 4:3 StatTile is missing the required props "label", "value".',
    ]);
  });

  test("an unknown component is reported at its name", () => {
    expect(typeProblems('Missing(label="x")')).toEqual(["WHIP5001 1:1 Cannot find name 'Missing'. (TS2304)"]);
  });

  test("a value that is not a component is reported at its name", () => {
    const problems = typeProblems('@let Card = 1\nCard(title="x")');
    expect(problems).toHaveLength(1);
    expect(problems[0]).toStartWith("WHIP5001 2:1 Argument of type 'number' is not assignable");
  });

  test("children and slots are checked in the caller's scope", () => {
    const card = "@props\n  title: string\n\nsection\n  @children\n  @render footer";
    const body =
      '@import Card from "./Card.whip"\n\n@let count = 1\nCard(title="x")\n  p {count.toFixed()}\n  p {cuont}\n' +
      "  @slot footer\n    p {count.nope}";
    expect(typeProblems(body, { "Card.whip": card })).toEqual([
      "WHIP5001 6:6 Cannot find name 'cuont'. Did you mean 'count'? (TS2552)",
      "WHIP5001 8:14 Property 'nope' does not exist on type '1'. (TS2339)",
    ]);
  });
});

describe("@component", () => {
  test("parameters are props, checked at calls and in scope in the body", () => {
    const body =
      "@component Row(label: string, href?: string, size = 2)\n  a(href={href}) {label.toUpperCase()} {size.toFixed()}\n\n" +
      'Row(label="a")\nRow(lable="b")';
    // TypeScript reports the unknown prop and stops there, so the missing `label` is not reported as well.
    expect(typeProblems(body)).toEqual(['WHIP5002 5:5 Row has no prop named "lable".']);
    expect(typeProblems(`${body}\nRow`)).toEqual([
      'WHIP5002 5:5 Row has no prop named "lable".',
      'WHIP5003 6:1 Row is missing the required prop "label".',
    ]);
    expect(typeProblems('@component Row(size = 2)\n  p {size.nope}\n\nRow(size="x")')).toEqual([
      "WHIP5001 2:11 Property 'nope' does not exist on type 'number'. (TS2339)",
      "WHIP5001 4:5 Type 'string' is not assignable to type 'number'. (TS2322)",
    ]);
  });

  test("parameter types and defaults are checked", () => {
    expect(typeProblems('@component Row(size: number = "x")\n  p {size}\n\nRow')).toEqual([
      "WHIP5001 1:16 Type 'string' is not assignable to type 'number'. (TS2322)",
    ]);
  });

  test("a component without parameters takes no props", () => {
    expect(typeProblems("@component Divider()\n  hr\n\nDivider\nDivider(x={1})")).toEqual([
      'WHIP5002 5:9 Divider has no prop named "x".',
    ]);
  });

  test("the body does not see the file's props or @let", () => {
    // `heading`, not `name`: the DOM library declares a global `name`.
    expect(typeProblems("@props\n  heading: string\n\n@component Hi()\n  p {heading}\n\nHi")).toEqual([
      "WHIP5001 5:6 Cannot find name 'heading'. (TS2304)",
    ]);
  });
});

describe("element attributes", () => {
  test("values, interpolations, toggles and style properties are checked", () => {
    const body = 'a(href={nope1} title="Hi {nope2}" .on={nope3} style:width="{nope4}px" {...nope5}) x';
    expect(typeProblems(body).map((line) => line.split(" ").slice(0, 2).join(" "))).toEqual([
      "WHIP5001 1:9",
      "WHIP5001 1:27",
      "WHIP5001 1:40",
      "WHIP5001 1:61",
      "WHIP5001 1:75",
    ]);
  });

  test("@html and text interpolation are checked", () => {
    expect(typeProblems("p\n  @html nope\n  | Hi {nope2}")).toEqual([
      "WHIP5001 2:9 Cannot find name 'nope'. (TS2304)",
      "WHIP5001 3:9 Cannot find name 'nope2'. (TS2304)",
    ]);
  });
});

describe("@server and @client", () => {
  const server = `@server
  state q: t.String({ maxLength: 100 }) = ""
  state page = 1
  state sort: "name" | "email" = "name"
  state form: t.Nullable(t.Object({ name: t.String() })) = null
  load results = [q, String(page), sort]

  action goTo(target: t.Integer())
    page = target

  action save()
    if (!form) return fail({ name: "Enter a name." })
    dispatch("toast", { message: form.name })

@client
  state open = false
`;

  test("states, loads, actions and built-ins are in scope with their types", () => {
    const body = `${server}
@if errors.name
  p {errors.name}
button(disabled={pending(save)} on:click={goTo(page + 1); open = !open}) {results.length}
@if form
  p {form.name}`;
    expect(typeProblems(body)).toEqual([]);
  });

  test("action parameters have their schema types", () => {
    expect(typeProblems(`${server}\nbutton(on:click={goTo("2")}) Next`)).toEqual([
      "WHIP5001 18:23 Argument of type 'string' is not assignable to parameter of type 'number'. (TS2345)",
    ]);
  });

  test("state initial values are checked against their schema", () => {
    expect(typeProblems('@server\n  state n: t.Integer() = "x"\n\np {n}')).toEqual([
      "WHIP5001 2:26 Argument of type 'string' is not assignable to parameter of type 'number'. (TS2345)",
    ]);
  });

  test("ctx is the resolved context, with the request's session (decision 0103)", () => {
    const body =
      '@server\n  load id = ctx.session.id ?? "guest"\n  load nope = ctx.session.token\n\np {id} {String(nope)}';
    expect(typeProblems(body)).toEqual([
      "WHIP5001 3:27 Property 'token' does not exist on type 'SessionHandle'. (TS2339)",
    ]);
  });
});

test("a file that does not parse reports only its parse errors", () => {
  const problems = typeProblems("p {nope\n");
  expect(problems.every((line) => !line.startsWith("WHIP5"))).toBe(true);
  expect(problems.length).toBeGreaterThan(0);
});

describe("@markdown blocks", () => {
  test("expressions are type-checked in scope", () => {
    expect(typeProblems("@props\n  name: string\n\n@markdown\n  # Hi {name.nope}\n\n  {nmae}")).toEqual([
      "WHIP5001 5:14 Property 'nope' does not exist on type 'string'. (TS2339)",
      "WHIP5001 7:4 Cannot find name 'nmae'. (TS2304)",
    ]);
  });
});
