/**
 * The client compiler of milestone 6 (decisions 0260, 0261 and 0270): where each piece of markup runs, what the
 * browser receives, and the compile errors of the brief's rule 4. Through `compile()`, so positions are real.
 */
import { describe, expect, test } from "bun:test";
import { compile, type CompileResult } from "../../src/compiler/index";
import { render } from "./render";

function compiled(source: string, filename = "Island.whip"): CompileResult {
  return compile(source, { filename, id: "test/Island" });
}

/** `CODE line:column message` for every diagnostic. */
function problems(source: string): string[] {
  return compiled(source).diagnostics.map(
    (d) => `${d.code} ${String(d.span.start.line)}:${String(d.span.start.column)} ${d.message}`,
  );
}

/** The client module's functions, one per entry, without the arrow head. */
function fns(source: string): string[] {
  const { client, diagnostics } = compiled(source);
  if (diagnostics.length > 0) throw new Error(diagnostics.map((d) => d.message).join("\n"));
  const body = /fns: \[\n([\s\S]*)\n {2}\],/.exec(client ?? "")?.[1] ?? "";
  return body.split(/,\n {4}(?=\(|async \()/).map((fn) => fn.replace(/^ {4}/, "").replace(/,$/, ""));
}

const LIVE = `@import { archive } from "./db"

@props
  user: { id: number; name: string; secret: string }

@server
  state page = 1
  state q: t.String() = ""
  load rows = [{ id: 1, name: "a", secret: "s" }]

  action remove(id: t.Integer())
    page = id

  action save()
    page = 1

@client
  state confirming: number | null = null
  state open = false
`;

describe("where code runs", () => {
  test("a component without browser code gets no client module", () => {
    expect(compiled("p Hello").client).toBeUndefined();
    expect(compiled(`${LIVE.replace(/@client[\s\S]*$/, "")}\nbutton(on:click={save()}) s\n`).client).toBeUndefined();
  });

  test("@client alone gets a module and a root, even without functions", () => {
    const result = compiled("@client\n  state open = false\n\np a\n");
    expect(result.client).toContain("fns: [\n  ],");
    expect(result.code).toContain('data-w-client=\\"test/Island\\"');
  });

  test("attributes, class toggles, style properties, show and text that mention client state run in the browser", () => {
    const list = fns(
      "@client\n  state open = false\n  state n = 2\n\n" +
        'p(aria-expanded={open} title="n is {n}" .on={open} style:width={n} show={open}) Count {n}\n' +
        "p(title={1 + 1}) static\n",
    );
    expect(list).toEqual([
      "($$s) => ($$s.state.open)",
      '($$s) => ("n is " + $t($$s.state.n))',
      "($$s) => ($$s.state.open)",
      "($$s) => ($$s.state.n)",
      "($$s) => ($$s.state.open)",
      '($$s) => ("Count " + $t($$s.state.n))',
    ]);
  });

  test("the markup carries the function indexes and the server's first values", () => {
    const { code } = compiled(
      "@client\n  state open = false\n\np(aria-expanded={open} .on={open} style:width={open ? 1 : 2} show={open}) a\n",
    );
    expect(code).toContain('$w.attr("aria-expanded", (open))');
    expect(code).toContain('$w.attr("hidden", (!(open)))');
    expect(code).toContain('data-w-show=\\"3\\"');
    expect(code).toContain('data-w-attr=\\"aria-expanded:0\\"');
    expect(code).toContain('data-w-class=\\"on:1\\"');
    expect(code).toContain('data-w-style=\\"width:2\\"');
    // One element at the top level is the root itself.
    expect(code).toContain('data-w-client=\\"test/Island\\"');
    expect(code).not.toContain("data-w-wrap");
  });

  test("show without client state is computed on the server only", () => {
    const result = compiled("@props\n  n: number\n\np(show={n > 1}) a\n");
    expect(result.client).toBeUndefined();
    expect(result.code).toContain('$w.attr("hidden", (!(n > 1)))');
  });

  test("several top-level nodes are wrapped; the doctype stays outside", () => {
    const { code } = compiled("@client\n  state open = false\n\n@doctype\np a\np b\n");
    expect(code).toContain('<!DOCTYPE html><div data-w-wrap=\\"true\\" data-w-client=\\"test/Island\\"');
    expect(code).toContain('$w.attr("data-w-state", ($w.json({ open })))');
  });

  test("client state is computed on the server for the first render, with its type", () => {
    const { code } = compiled(LIVE + "\nspan {confirming}\n");
    expect(code).toContain("const confirming: number | null = (null);");
    expect(code).toContain("const open = (false);");
  });
});

describe("handlers", () => {
  test("statements, assignments to client state and $event run in the browser", () => {
    expect(
      fns('@client\n  state t = ""\n\nbody(on:toast.window={t = $event.detail.message; console.log(t)}) a\n'),
    ).toEqual(["($$s, $event) => {\n$$s.state.t = $event.detail.message; console.log($$s.state.t)\n}"]);
  });

  test("calling an action sends a request with arguments evaluated in the browser", () => {
    const list = fns(LIVE + "\nbutton(on:click={remove(confirming ?? 0); open = false}) a\n");
    expect(list).toEqual([
      '($$s, $event) => {\n$$s.call("remove", [$$s.state.confirming ?? 0]); $$s.state.open = false\n}',
    ]);
  });

  test("a handler that only calls an action with server values keeps the milestone 5 form", () => {
    const { code, client } = compiled(LIVE + "\nbutton(on:click={remove(user.id)}) a\n");
    expect(code).toContain('action: "remove", args: [(user.id)]');
    expect(client).toContain("fns: [\n  ],");
  });

  test("both forms share one data-w-on list", () => {
    const { code } = compiled(LIVE + "\nbutton(on:click={save()} on:focus={open = true}) a\n");
    expect(code).toContain(
      '$w.json([{ event: "click", modifiers: [], action: "save", args: [] }, { event: "focus", modifiers: [], fn: 0 }])',
    );
  });

  test("modifiers are kept as written", () => {
    const { code } = compiled('@client\n  state q = ""\n\ninput(on:input.debounce.300ms.prevent={q = $event.type})\n');
    expect(code).toContain('modifiers: ["debounce.300ms","prevent"], fn: 0');
  });

  test("await makes the function async", () => {
    expect(fns(LIVE + "\nbutton(on:click={await save(); open = false}) a\n")[0]).toStartWith("async ($$s, $event)");
  });

  test("names the handler declares hide component names", () => {
    expect(fns(LIVE + "\nbutton(on:click={const open = 1; console.log(open, page)}) a\n")).toEqual([
      '($$s, $event) => {\nconst open = 1; console.log(open, $$s.cap("page"))\n}',
    ]);
  });

  test("a handler on an island", () => {
    expect(fns("@client\n  state n = 0\n\nbutton(on:click={n += 1}) {n}\n")).toEqual([
      "($$s, $event) => {\n$$s.state.n += 1\n}",
      "($$s) => ($t($$s.state.n))",
    ]);
  });
});

describe("captures: only the exact path, never a whole object", () => {
  test("a property path is captured, not its object", () => {
    const { code, client } = compiled(LIVE + "\nspan(show={confirming === user.id}) a\n");
    expect(client).toContain('$$s.state.confirming === $$s.cap("user.id")');
    expect(code).toContain('$w.json({ "user.id": (user.id) })');
    expect(code).not.toContain('"user": (user)');
  });

  test("inside @for each element captures its own item's value", () => {
    const { code } = compiled(
      LIVE + "\n@for row in rows key row.id\n  button(on:click={confirming = row.id}) {row.name}\n",
    );
    expect(code).toContain('$w.json({ "row.id": (row.id) })');
    expect(code).not.toMatch(/"row": \(row\)/);
  });

  test("a method call captures the value it is called on", () => {
    expect(fns(LIVE + '\nbutton(on:click={open = user.name.startsWith("a")}) a\n')[0]).toContain(
      '$$s.cap("user.name").startsWith("a")',
    );
  });

  test("computed keys extend the path only when the key is a server value", () => {
    const list = fns(LIVE + '\n@let key = "name"\nbutton(on:click={open = !!user[key] && !!rows[0].name}) a\n');
    expect(list[0]).toContain('$$s.cap("user[key]")');
    expect(list[0]).toContain('$$s.cap("rows[0].name")');
    const browserKey = fns(LIVE + '\n@let key = "name"\nbutton(on:click={open = !!rows[confirming ?? 0]}) a\n');
    // The key is client state, so the array itself is what the code reads.
    expect(browserKey[0]).toContain('$$s.cap("rows")[$$s.state.confirming ?? 0]');
  });

  test("shorthand properties keep their key", () => {
    expect(fns(LIVE + "\nbutton(on:click={console.log({ page, open })}) a\n")[0]).toContain(
      'console.log({ page: $$s.cap("page"), open: $$s.state.open })',
    );
  });

  test("no capture anywhere in the admin example is a whole object", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    for (const name of ["Users", "AdminLayout"]) {
      const source = readFileSync(join(import.meta.dir, `../../../../examples/admin/views/${name}.whip`), "utf8");
      const { code, client } = compile(source, { filename: `${name}.whip`, id: name });
      const keys = [...(client ?? "").matchAll(/\$\$s\.cap\("([^"]+)"\)/g)].map((match) => match[1]);
      expect(keys.every((key) => key === "user.id")).toBe(true);
      expect(code).not.toMatch(/"user": \(user\)/);
    }
  });
});

describe("pending()", () => {
  test("mixed with other code it runs in the browser, and is false on the server", () => {
    const { code, client } = compiled(LIVE + '\nbutton(disabled={pending(save) || open}) {pending() ? "…" : "Save"}\n');
    expect(client).toContain('($$s) => ($$s.pending("save") || $$s.state.open)');
    expect(client).toContain('$t($$s.pending() ? "…" : "Save")');
    expect(code).toContain('$w.attr("disabled", (false || open))');
    expect(code).toContain('$w.escape((false ? "…" : "Save"))');
  });

  test("its argument must be an action", () => {
    expect(problems(LIVE + "\nbutton(disabled={pending(nope) || open}) a\n")).toEqual([
      "WHIP3012 21:26 `nope` is not an action of this component.",
    ]);
    expect(problems(LIVE + "\nbutton(disabled={pending(1, 2) || open}) a\n")).toEqual([
      "WHIP3012 21:18 `pending()` takes the name of one action and optionally its arguments, or nothing for any action.",
    ]);
  });
});

describe("bindings, stores and modals", () => {
  test("bind: on client state is kept by the browser and rendered by the server", () => {
    const { code } = compiled('@client\n  state q = "x"\n\ninput(bind:value={q})\n');
    expect(code).toContain('$w.attr("value", (q))');
    expect(code).toContain('data-w-bind=\\"value:q\\"');
  });

  test("a store is read through the scope and imported by the client module only", () => {
    const source =
      '@import { cart as basket, other } from "../stores/cart"\n@import { date } from "../format"\n\n' +
      "@client\n  store basket\n\nbutton(on:click={basket.items = []}) {basket.items.length}\ninput(bind:value={basket.note})\n";
    const { client, code } = compiled(source);
    expect(client).toContain('import { cart as basket } from "../stores/cart";');
    expect(client).not.toContain("format");
    expect(client).toContain("stores: { basket },");
    expect(client).toContain("$$s.stores.basket.items = []");
    expect(code).toContain('data-w-bind=\\"value:basket.note\\"');
  });

  test("default and namespace store imports", () => {
    const { client } = compiled(
      '@import cart from "./a"\n@import * as all from "./b"\n\n@client\n  store cart\n  store all\n\np {cart.n}\n',
    );
    expect(client).toContain('import cart from "./a";');
    expect(client).toContain('import * as all from "./b";');
  });

  test("dialog(modal) becomes data-w-modal", () => {
    const { code, client } = compiled("dialog(modal) a\n");
    expect(code).toContain('<dialog data-w-modal=\\"true\\" data-w-client=\\"test/Island\\">');
    expect(client).toBeDefined();
  });
});

describe("compile errors", () => {
  test("assigning server state, a load, a prop or a template value in a handler is WHIP3009", () => {
    expect(
      problems(LIVE + "\n@let x = 1\nbutton(on:click={page = 2; rows = []; user = user; x = 2; open = true}) a\n"),
    ).toEqual([
      "WHIP3009 22:18 `page` is server state: it can only change in an action, not in a handler.",
      "WHIP3009 22:28 `rows` is a load: it is computed again before every render and cannot be changed.",
      "WHIP3009 22:39 `user` is a prop: it cannot be changed.",
      "WHIP3009 22:52 `x` is a value of the server render: a handler cannot change it.",
    ]);
  });

  test("calling an imported function in browser code is WHIP3010; stores are not functions of the server", () => {
    expect(problems(LIVE + "\nbutton(on:click={open = archive(1)}) a\np(title={archive(confirming)})\n")).toEqual([
      "WHIP3010 21:25 `archive` is imported, so it exists only on the server; handlers run in the browser.",
      "WHIP3010 22:10 `archive` is imported, so it exists only on the server, but this expression runs in the browser because it uses client state.",
    ]);
  });

  test("client state in @server is WHIP3013, in control flow and other server code WHIP3015", () => {
    const source =
      LIVE.replace("    page = id", "    page = confirming ?? id") +
      '\n@if open\n  p a\n@for x in [open] key x\n  p {x}\n@match open\n  @case true\n    p b\n@let o = open\n@html String(open)\nC(x={open})\np(class={open ? "a" : "b"} {...{ a: open }})\n';
    expect(problems(source).map((line) => line.split(" ").slice(0, 2).join(" "))).toEqual([
      "WHIP3013 12:12",
      // @if, @for and @match on client state render in the browser in a component with @client (decision 0501).
      "WHIP3015 28:10",
      "WHIP3015 29:14",
      "WHIP3015 30:6",
      "WHIP3015 31:10",
      "WHIP3015 31:37",
    ]);
    // Without @client, control flow on pending() still runs on the server.
    const serverOnly = "@server\n  state x = 1\n  action save()\n\n@if pending(save)\n  p a\n";
    expect(problems(serverOnly)[0]).toContain("control flow runs on the server");
    expect(compiled(serverOnly).diagnostics[0]?.suggestion).toContain("show={...}");
  });

  test("binding to state without a schema is WHIP3011", () => {
    expect(problems(LIVE + "\ninput(bind:value={page})\n")).toEqual([
      "WHIP3011 21:19 `page` has no `t` schema, so only the server may change it: it cannot be bound.",
    ]);
  });

  test("text with client state needs its own element (WHIP3016)", () => {
    expect(problems("@client\n  state n = 0\n\np\n  | {n}\n  span x\n| {n}\np <b>{n}</b>\n")).toEqual([
      "WHIP3016 5:6 Text that uses client state must be the only content of its element.",
      "WHIP3016 7:4 Text that uses client state must be the only content of its element.",
      "WHIP3016 8:1 Text that uses client state cannot also contain HTML: the browser writes it as plain text.",
    ]);
  });

  test("browser-only names where they have no value (WHIP3013)", () => {
    expect(
      problems(
        LIVE +
          "\np(title={open ? $event : 1})\np(title={open ? save() : 1})\nbutton(on:click={open = !!save}) a\nbutton(on:click={fail({}); open = true}) b\n",
      ),
    ).toEqual([
      "WHIP3013 21:17 `$event` exists only in event handlers (`on:...`).",
      "WHIP3013 22:17 `save` is an action: only event handlers can call it, not an expression that computes a value.",
      "WHIP3013 23:27 `save` is an action: browser code can only call it.",
      "WHIP3013 24:18 `fail` exists only on the server, and this code runs in the browser.",
    ]);
  });

  test("changes in a value expression and to a store itself are WHIP3009", () => {
    expect(
      problems(
        '@import { cart } from "./c"\n\n@client\n  store cart\n  state n = 0\n\np(title={n++})\nbutton(on:click={cart = {}}) a\n',
      ),
    ).toEqual([
      "WHIP3009 7:10 `n` changes here, but this expression computes a value, and runs again whenever what it reads changes.",
      "WHIP3009 8:18 `cart` is a store: change its fields, not the store itself.",
    ]);
  });

  test("store lines name imports once (WHIP2008); stores are not available in @server (WHIP3013)", () => {
    expect(
      problems(
        '@import { cart } from "./c"\n@import type { T } from "./t"\n\n@server\n  load n = cart.items\n\n@client\n  store cart\n  store cart\n  store T\n  store x y\n\np a\n',
      ),
    ).toEqual([
      "WHIP2008 11:11 A `store` line names one imported store and nothing else.",
      "WHIP3013 5:12 `cart` is not available in a load: a store exists only in the browser; pass what an action needs as an argument, as in `checkout(cart.items)`.",
      "WHIP2008 9:3 `store cart` is already declared.",
      "WHIP2008 10:9 `T` is not imported, so it cannot be a store.",
    ]);
  });

  test("inside @component client state is out of scope and actions cannot be called", () => {
    expect(
      problems(
        LIVE +
          "\n@component Row(id: number)\n  button(on:click={remove(id); open = true; console.log(id)}) x\n  p(show={open}) y\n",
      ),
    ).toEqual([
      "WHIP3013 22:20 `remove` is not available inside `@component`: it has no actions.",
      "WHIP3013 22:32 `open` is client state of the component, which is not in scope inside `@component`.",
      "WHIP3013 23:11 `open` is client state of the component, which is not in scope inside `@component`.",
    ]);
  });

  test("islands repeat no prop name in client state", () => {
    expect(problems("@props\n  open: boolean\n\n@client\n  state open = false\n\np a\n")).toEqual([
      "WHIP2008 5:3 `open` is already declared.",
    ]);
  });

  test("show and hidden together are WHIP3001", () => {
    expect(problems("@client\n  state o = false\n\np(show={o} hidden) a\n")).toEqual([
      "WHIP3001 4:12 `hidden` is already set on this element by `show`.",
    ]);
  });
});

describe("rendering", () => {
  test("an island renders its first state, captures and root, and never leaks names into a nested island", async () => {
    const html = await render(
      {
        "Outer.whip":
          '@import Inner from "./Inner.whip"\n\n@props\n  user: { id: number; secret: string }\n\n@client\n  state open = false\n\n' +
          "section\n  button(aria-expanded={open} on:click={open = user.id > 0}) Toggle\n  Inner\n",
        "Inner.whip": "@client\n  state open = true\n\np(show={open}) inner\n",
      },
      "Outer.whip",
      { user: { id: 7, secret: "do not send" } },
    );
    expect(html).toBe(
      '<section data-w-client="Outer" data-w-state="{&quot;open&quot;:false}">' +
        '<button aria-expanded="false" data-w-on="[{&quot;event&quot;:&quot;click&quot;,&quot;modifiers&quot;:[],&quot;fn&quot;:1}]" data-w-attr="aria-expanded:0" data-w-cap="{&quot;user.id&quot;:7}">Toggle</button>' +
        '<p data-w-show="0" data-w-client="Inner" data-w-state="{&quot;open&quot;:true}">inner</p></section>',
    );
    expect(html).not.toContain("do not send");
  });
});

describe("the plan reaches every kind of markup", () => {
  test("spreads, @match, @component, slots and @if keep their browser code", () => {
    const { code, client, diagnostics } = compiled(
      "@props\n  kind: string\n\n@client\n  state open = false\n\n" +
        "@component Row(label: string)\n  button(on:click={console.log(label)}) {label}\n" +
        '@match kind\n  @case "a"\n    p({...{ id: "x" }} show={open}) a\n  @default\n    p(show={open}) b\n' +
        "C\n  p(show={open}) c\n  @slot side\n    p(show={open}) d\n@if open\n  C\n",
    );
    // @if on client state renders in the browser (decision 0501), where a component cannot.
    expect(diagnostics.map((d) => d.code)).toEqual(["WHIP3026"]);
    expect(code).toBe("");
    const ok = compiled(
      "@props\n  kind: string\n\n@client\n  state open = false\n\n" +
        "@component Row(label: string)\n  button(on:click={console.log(label)}) {label}\n" +
        '@match kind\n  @case "a"\n    p({...{ id: "x" }} show={open}) a\n  @default\n    p(show={open}) b\n' +
        'C\n  p(show={open}) c\n  @slot side\n    p(show={open}) d\nRow(label="x")\n',
    );
    expect(ok.diagnostics).toEqual([]);
    expect(ok.code).toContain('$w.json({ "label": (label) })');
    expect(ok.code).toContain('$w.attrs([$w.spread(({ id: "x" }), $$p), ["hidden", (!(open))]');
    expect(ok.code.match(/data-w-show/g)?.length).toBe(4);
    expect(client).toBeUndefined();
  });
});
