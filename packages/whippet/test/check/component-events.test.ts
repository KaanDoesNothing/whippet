/**
 * Events and bindings on component calls (decision 0671) and the owner of content passed to a component (decision
 * 0672): the parser, the compiled caller and callee, the rendered HTML, `whippet check` at the call, and the
 * declaration TypeScript importers see.
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compile } from "../../src/compiler/index";
import { parse } from "../../src/compiler/parser";
import { declaration } from "../../src/compiler/shadow/declaration";
import { importComponent, writeModule } from "../codegen/load";
import { problems, project, TYPE_CHECK_TIMEOUT } from "./helpers";

setDefaultTimeout(TYPE_CHECK_TIMEOUT);

/** A client component that sends `valuechange` from its root and puts its rest prop there. */
const PICKER = `@props
  value: string = ""
  on:valuechange: string
  ...attrs

@client
  state current = value

div(class="picker" {...attrs})
  button(type="button" on:click={current = "b"; dispatch("valuechange", "b")}) Pick b
  span {current}
`;

/** A static component that wraps its content in a dialog. */
const PANEL = `@props
  open: boolean = false
  on:openchange: boolean
  ...attrs

section(data-open={open} {...attrs})
  @children
`;

async function load(dir: string, name: string, source: string, others: Record<string, string> = {}) {
  for (const [other, text] of Object.entries(others)) {
    const result = compile(text, { filename: `${other}.whip`, id: `test/${other}` });
    expect(result.diagnostics).toEqual([]);
    writeModule(result.code, other, dir);
  }
  const { code, diagnostics } = compile(source, { filename: `${name}.whip`, id: `test/${name}` });
  expect(diagnostics).toEqual([]);
  writeModule(code, name, dir);
  return importComponent(dir, name);
}

let folder = 0;
const fresh = () => join(tmpdir(), `whippet-events-${String(Date.now())}-${String((folder += 1))}`);

describe("declaring events", () => {
  test("`on:name: Type` lines are events, not props; a prop may still be called `on`", () => {
    const { file, diagnostics } = parse(PICKER, "Picker.whip");
    expect(diagnostics).toEqual([]);
    expect(file.props?.events.map((event) => [event.name, event.type.code.trim()])).toEqual([
      ["valuechange", "string"],
    ]);
    expect(file.props?.props.map((prop) => prop.name)).toEqual(["value", "attrs"]);
    expect(parse("@props\n  on: boolean = false\n\np\n", "A.whip").file.props?.props[0]?.name).toBe("on");
  });

  test("an event needs a lower-case name and a type, no default, and is declared once", () => {
    for (const line of ["on:change", "on:change: string = x"]) {
      expect(parse(`@props\n  ${line}\n\np\n`, "A.whip").diagnostics.map((d) => d.code)).toEqual(["WHIP2008"]);
    }
    const twice = parse("@props\n  on:x: string\n  on:x: number\n\np\n", "A.whip");
    expect(twice.diagnostics.map((d) => d.message)).toEqual(['The event "x" is already declared.']);
  });

  test("declarations for TypeScript importers list each event as an optional handler", () => {
    const text = declaration(parse(PICKER, "Picker.whip").file, { filename: "Picker.whip" });
    expect(text).toContain('readonly "on:valuechange"?: ($event: CustomEvent<string>) => unknown;');
  });

  test("dispatch() in a handler sends the event from the component's root", () => {
    const { code, client } = compile(PICKER, { filename: "Picker.whip", id: "test/Picker" });
    expect(code).not.toContain("dispatch");
    expect(client ?? "").toContain('$$s.dispatch("valuechange", "b")');
  });
});

describe("handlers and bindings on calls", () => {
  const PAGE = `@import Picker from "./Picker.whip"
@import Panel from "./Panel.whip"

@client
  state chosen = ""
  state open = true

div
  Picker(value="a" on:valuechange={chosen = $event.detail})
  Panel(bind:open={open})
    button(type="button" on:click={open = false}) Close
  p {chosen}
`;

  test("the caller passes its handlers to the callee as a forward, with the depth of its own root", () => {
    const { code, diagnostics } = compile(PAGE, { filename: "Page.whip", id: "test/Page" });
    expect(diagnostics).toEqual([]);
    expect(code).toContain('"data-w-on": ($w.forward([{ event: "valuechange", modifiers: [], fn: 0 }], $$d))');
    expect(code).toContain(
      'open: (open), "data-w-on": ($w.forward([{ event: "openchange", modifiers: [], bind: "open" }], $$d))',
    );
    expect(code).toContain("depth: $$p");
  });

  test("forwarded handlers skip the callee's root; content passed in says how many roots it skips", async () => {
    const page = await load(fresh(), "Page", PAGE, { Picker: PICKER, Panel: PANEL });
    const html = await page.render({});
    // The picker is a client root: the caller's handler skips it. The panel is static: nothing to skip.
    expect(html).toContain(
      '<div class="picker" data-w-on="[{&quot;event&quot;:&quot;valuechange&quot;,&quot;modifiers&quot;:[],&quot;fn&quot;:0,&quot;up&quot;:1}]" data-w-client="test/Picker"',
    );
    expect(html).toContain(
      '<section data-open="true" data-w-on="[{&quot;event&quot;:&quot;openchange&quot;,&quot;modifiers&quot;:[],&quot;bind&quot;:&quot;open&quot;}]">',
    );
    expect(html).not.toContain("data-w-up");
  });

  test("content rendered inside a callee's root carries data-w-up; the element's own handlers join the caller's", async () => {
    const WRAP = `@props
  ...attrs

@client
  state n = 0

div(on:click={n += 1} {...attrs})
  @children
`;
    const USE = `@import Wrap from "./Wrap.whip"

@client
  state hits = 0

Wrap(on:click={hits += 1})
  button(type="button" on:click={hits += 2}) Hit
`;
    const use = await load(fresh(), "Use", USE, { Wrap: WRAP });
    const html = await use.render({});
    expect(html).toContain(
      '<div data-w-on="[{&quot;event&quot;:&quot;click&quot;,&quot;modifiers&quot;:[],&quot;fn&quot;:0,&quot;up&quot;:1},{&quot;event&quot;:&quot;click&quot;,&quot;modifiers&quot;:[],&quot;fn&quot;:0}]" data-w-client="test/Wrap"',
    );
    expect(html).toContain('data-w-up="1">Hit</button>');
  });
});

describe("whippet check at the call", () => {
  test("$event.detail has the declared type; bind: needs a matching prop and detail", () => {
    const dir = project({
      "Picker.whip": PICKER,
      "Panel.whip": PANEL,
      "Plain.whip": "@props\n  title: string\n\np {title}\n",
      "Page.whip": `@import Picker from "./Picker.whip"
@import Panel from "./Panel.whip"
@import Plain from "./Plain.whip"

@client
  state chosen = ""
  state count = 0
  state open = false

Picker(on:valuechange={chosen = $event.detail})
Picker(on:valuechange={count = $event.detail})
Picker(on:click={chosen = String($event.clientX)})
Panel(bind:open={open})
Panel(bind:open={chosen})
Plain(title="x" on:click={count = 1})
`,
    });
    const found = problems(dir)
      .filter((line) => !line.includes("WHIP9001"))
      .map((line) => line.split(" ").slice(0, 3).join(" "));
    expect(found).toEqual([
      "Page.whip WHIP5001 11:24",
      "Page.whip WHIP5001 14:12",
      "Page.whip WHIP5001 14:24",
      "Page.whip WHIP5002 15:17",
    ]);
  });

  test("dispatch() takes the declared detail type", () => {
    const dir = project({
      "Picker.whip": PICKER.replace('dispatch("valuechange", "b")', 'dispatch("valuechange", 2)'),
    });
    const found = problems(dir).filter((line) => !line.includes("WHIP9001"));
    expect(found.map((line) => line.split(" ")[1])).toEqual(["WHIP5001"]);
  });
});
