/**
 * Compile errors of live components (decision 0171), each with its exact line and column, through `compile()`
 * so the parser's positions are the real ones.
 */
import { describe, expect, test } from "bun:test";
import { compile } from "../../src/compiler/index";

/** `CODE line:column message` for every diagnostic. */
function problems(source: string, filename = "Live.whip"): string[] {
  return compile(source, { filename, id: "test/Live" }).diagnostics.map(
    (d) => `${d.code} ${String(d.span.start.line)}:${String(d.span.start.column)} ${d.message}`,
  );
}

const SERVER = `@import { archive, format } from "./db"

@props
  start: number = 0

@server
  state page = 1
  state q: t.String() = ""
  state form: t.Object({ name: t.String() }) = { name: "" }
  load rows = archive(page)

  action next()
    page += 1

  action edit(id: t.Integer())
    page = id
`;

describe("handlers", () => {
  test("calling one action with captured arguments is fine", () => {
    expect(
      problems(`${SERVER}\nbutton(on:click={next()}) a\nbutton(on:click.prevent={edit(rows.length + start)}) b\n`),
    ).toEqual([]);
  });

  test("assigning server state in a handler is WHIP3009 at the name", () => {
    expect(problems(`${SERVER}\nbutton(on:click={page = 2}) a\n`)).toEqual([
      "WHIP3009 18:18 `page` is server state: it can only change in an action, not in a handler.",
    ]);
    expect(problems(`${SERVER}\nbutton(on:click={form.name = "x"; next()}) a\n`)).toEqual([
      "WHIP3009 18:18 `form` is server state: it can only change in an action, not in a handler.",
    ]);
    expect(problems(`${SERVER}\nbutton(on:click={rows = []}) a\nbutton(on:click={start++}) b\n`)).toEqual([
      "WHIP3009 18:18 `rows` is a load: it is computed again before every render and cannot be changed.",
      "WHIP3009 19:18 `start` is a prop: it cannot be changed.",
    ]);
  });

  test("a template value cannot be changed in a handler either", () => {
    expect(problems(`${SERVER}\n@for row in rows key row\n  button(on:click={row = 1}) a\n`)).toEqual([
      "WHIP3009 19:20 `row` is a value of the server render: a handler cannot change it.",
    ]);
  });

  test("calling an imported function in a handler is WHIP3010", () => {
    expect(
      problems(`${SERVER}\nbutton(on:click={archive(page)}) a\nbutton(on:click={edit(format(page))}) b\n`),
    ).toEqual([
      "WHIP3010 18:18 `archive` is imported, so it exists only on the server; handlers run in the browser.",
      "WHIP3010 19:23 `format` is imported, so it exists only on the server; handlers run in the browser.",
    ]);
  });

  test("a misspelled action is WHIP3012 with a suggestion", () => {
    const [problem] = compile(`${SERVER}\nbutton(on:click={nxt()}) a\n`, {
      filename: "Live.whip",
      id: "x",
    }).diagnostics;
    expect(problem?.code).toBe("WHIP3012");
    expect(problem?.span.start.column).toBe(18);
    expect(problem?.suggestion).toBe("Did you mean `next`?");
  });

  test("anything else runs in the browser (milestone 6)", () => {
    expect(
      problems(`${SERVER}\nbutton(on:click={next(); edit(1)}) a\nbutton(on:click={edit($event.detail)}) b\n`),
    ).toEqual([]);
    // A handler on a call is forwarded to the component (decision 0671).
    expect(problems(`${SERVER}\nButton(on:click={next()})\nbutton(on:click={alert("hi")}) b\n`)).toEqual([]);
    expect(problems("button(on:click={go()}) a\n")).toEqual([]);
  });

  test("a local shadowing an action is not the action", () => {
    expect(problems(`${SERVER}\n@let next = 1\nbutton(on:click={next()}) a\n`)).toEqual([
      "WHIP3013 19:18 `next` is a value of the server render, and the browser receives only its JSON: it cannot call it.",
    ]);
  });
});

describe("bindings", () => {
  test("schema-backed state and dotted paths bind", () => {
    expect(problems(`${SERVER}\ninput(bind:value={q})\ninput(bind:value={form.name})\n`)).toEqual([]);
  });

  test("state without a schema, loads and props are WHIP3011", () => {
    expect(
      problems(`${SERVER}\ninput(bind:value={page})\ninput(bind:value={rows})\ninput(bind:checked={nope})\n`),
    ).toEqual([
      "WHIP3011 18:19 `page` has no `t` schema, so only the server may change it: it cannot be bound.",
      "WHIP3011 19:19 `rows` is a load: `bind:` needs client state, a store, or server state with a `t` schema.",
      "WHIP3011 20:21 `nope` is not declared: `bind:` needs client state, a store, or server state with a `t` schema.",
    ]);
  });

  test("only value and checked, only paths, only once", () => {
    expect(
      problems(`${SERVER}\ninput(bind:text={q})\ninput(bind:value={form[q]})\ninput(value="x" bind:value={q})\n`),
    ).toEqual([
      "WHIP2004 18:7 `bind:text` is not supported.",
      "WHIP2004 19:19 `bind:value` needs a state name or a dotted path such as `form.name`.",
      "WHIP3001 20:17 `value` is already set on this element.",
    ]);
  });

  test("outside live components only client state binds; a call binds any prop (decision 0671)", () => {
    expect(problems("input(bind:value={q})\n")).toEqual([
      "WHIP3011 1:19 `q` is not declared: `bind:` needs client state, a store, or server state with a `t` schema.",
    ]);
    expect(problems('@client\n  state q = ""\n\ninput(bind:value={q})\n')).toEqual([]);
    expect(problems(`${SERVER}\nField(bind:value={q})\n`)).toEqual([]);
    expect(problems("@client\n  state open = false\n\nDialog(bind:open={open})\n")).toEqual([]);
    expect(problems("Dialog(bind:open={open})\n")).toEqual([
      "WHIP3011 1:19 `open` is not declared: `bind:` needs client state, a store, or server state with a `t` schema.",
    ]);
  });
});

describe("pending()", () => {
  test("as a whole attribute value, with an action or none", () => {
    expect(problems(`${SERVER}\nbutton(disabled={pending(next)}) a\nul(aria-busy={pending()})\n`)).toEqual([]);
  });

  test("an unknown action or a bad argument is WHIP3012", () => {
    expect(problems(`${SERVER}\nbutton(disabled={pending(nex)}) a\nbutton(disabled={pending(1)}) b\n`)).toEqual([
      "WHIP3012 18:26 `nex` is not an action of this component.",
      "WHIP3012 19:18 `pending()` takes the name of one action, or nothing for any action.",
    ]);
  });

  test("inside other code it runs in the browser; in control flow WHIP3015; outside live components WHIP3013", () => {
    expect(problems(`${SERVER}\nbutton(disabled={pending() || page > 2}) a\np {pending() ? "…" : ""}\n`)).toEqual([]);
    expect(problems(`${SERVER}\n@if pending()\n  p a\n`)).toEqual([
      "WHIP3015 18:5 `pending()` changes in the browser while an action runs, but control flow runs on the server, once per render.",
    ]);
    expect(problems("p {pending()}\n")).toEqual([
      "WHIP3013 1:4 `pending()` is only available in live components, which have `@server`.",
    ]);
    expect(problems(`${SERVER}\n@component Row()\n  button(disabled={pending()}) a\n`)).toEqual([
      "WHIP3013 19:20 `pending()` is not available inside `@component`: it has no actions.",
    ]);
  });
});

describe("the markup of a live component", () => {
  test("@for needs a key, also in local components", () => {
    expect(
      problems(
        `${SERVER}\n@for row in rows\n  p {row}\n@component Row(items: string[])\n  @for item in items\n    p {item}\n`,
      ),
    ).toEqual([
      "WHIP3008 18:1 A `@for` in a live component needs a key, so updates keep each item's element and its focus.",
      "WHIP3008 21:3 A `@for` in a live component needs a key, so updates keep each item's element and its focus.",
    ]);
    expect(problems("@for row in [1]\n  p {row}\n")).toEqual([]);
  });

  test("changing server values in the markup is WHIP3009", () => {
    expect(problems(`${SERVER}\np {page++}\n@let x = (q = "a")\n`)).toEqual([
      "WHIP3009 18:4 `page` is server state: it can only change in an action, not in the markup.",
      "WHIP3009 19:11 `q` is server state: it can only change in an action, not in the markup.",
    ]);
  });

  test("@children and @render are WHIP3013", () => {
    expect(problems(`${SERVER}\n@children\n@render footer\n`)).toEqual([
      "WHIP3013 18:1 `@children` is not available in a live component: an action re-renders it without its caller's content.",
      "WHIP3013 19:1 `@render footer` is not available in a live component: an action re-renders it without its caller's content.",
    ]);
  });
});

describe("the server section", () => {
  test("guard, init, loads and actions see what exists when they run", () => {
    const source = `@server
  guard page > 0
  state page = 1
  state size = rows.length
  load rows = [page]
  load bad = (page = 2)

  action next()
    page = rows.length
`;
    expect(problems(source)).toEqual([
      "WHIP3013 2:9 `page` is not available in a guard: the guard runs before state is created and before every action, so it sees only props and `ctx`.",
      "WHIP3013 4:16 `rows` is not available in a state's initial value: state is created before the first loads run.",
      "WHIP3009 6:15 `page` is server state: it can only change in an action, not in a load.",
      "WHIP3013 9:12 `rows` is not available in an action: loads run after the action, before each render.",
    ]);
  });

  test("an action may change state, and its locals and parameters hide state", () => {
    const source = `@props
  title: string

@server
  state page = 1

  action go(page: t.Integer())
    const title2 = title
    page = page + 1

  action other()
    title = "x"
`;
    expect(problems(source)).toEqual(["WHIP3009 12:5 `title` is a prop: it cannot be changed."]);
  });

  test("every parameter needs a t schema, once", () => {
    expect(problems("@server\n  action go(id: number, id: t.Integer())\n")).toEqual([
      "WHIP2008 2:17 Parameter `id` needs a `t` schema, not a TypeScript type.",
      "WHIP2008 2:25 Parameter `id` is already declared.",
    ]);
  });

  test("names are declared once and never reuse a built-in or an Object member", () => {
    expect(
      problems("@props\n  page: number\n\n@server\n  state page = 1\n  load errors = 1\n  action toString()\n"),
    ).toEqual([
      "WHIP2008 5:3 `page` is already declared.",
      "WHIP2008 6:3 `errors` is a built-in of `@server`.",
      "WHIP2008 7:3 `toString` cannot be an action name: the server never calls an action named like a built-in object member.",
    ]);
  });

  test("an import named like a built-in is hidden by it, so it is WHIP2008 (decision 0873)", () => {
    const source = (imports: string) => `${imports}\n\n@server\n  state n = 1\n\np {n}\n`;
    const found = compile(
      source('@import { t, locale } from "whippet-lang/i18n"\n@import { fail as f, ctx } from "./x"'),
      {
        filename: "Live.whip",
        id: "test/Live",
      },
    ).diagnostics;
    expect(
      found.map((d) => `${d.code} ${String(d.span.start.line)}:${String(d.span.start.column)} ${d.message}`),
    ).toEqual([
      "WHIP2008 1:1 The import `t` is hidden by the built-in `t` of `@server`, the schema builder.",
      "WHIP2008 2:1 The import `ctx` is hidden by the built-in `ctx` of `@server`.",
    ]);
    expect(found[0]?.suggestion).toContain("Import `translate` from whippet-lang/i18n");
    expect(found[1]?.suggestion).toBe("Import it under another name: `{ ctx as other }`.");
    // Elysia's `t` is the built-in; a component without @server has no built-ins.
    expect(problems(source('@import { t } from "elysia"'))).toEqual([]);
    expect(problems('@import { t } from "whippet-lang/i18n"\n\np {t("hi")}\n')).toEqual([]);
  });

  test("@server in a page with @route is WHIP3014", () => {
    expect(problems("@route\n  load x = 1\n\n@server\n  state n = 1\n\np {x}\n", "pages/x.whip")).toEqual([
      "WHIP3014 4:1 A page with `@route` cannot have `@server`: an action re-renders the live component without the request's route data.",
    ]);
  });

  test("client state is not available in @server", () => {
    expect(problems("@server\n  load x = open\n\n@client\n  state open = false\n")).toEqual([
      "WHIP3013 2:12 `open` is not available in a load: client state exists only in the browser.",
    ]);
  });
});
