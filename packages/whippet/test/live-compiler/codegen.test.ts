/**
 * The compiled shape of live components (decisions 0170 and 0171): snapshots of the admin example's live views,
 * and the details of action bodies, captured arguments and runtime attributes.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { compile } from "../../src/compiler/index";
import { boundPaths } from "../../src/compiler/live/bound";
import { actionBody } from "../../src/compiler/live/codegen";
import { failKeys } from "../../src/compiler/live/errors";
import { fileNames } from "../../src/compiler/live/names";
import { parse } from "../../src/compiler/parser";
import { compileOrThrow } from "./load";

const ADMIN = join(import.meta.dir, "../../../../examples/admin/views");

function admin(name: string): ReturnType<typeof compile> {
  const source = readFileSync(join(ADMIN, `${name}.whip`), "utf8");
  return compile(source, { filename: `${name}.whip`, id: `examples/admin/views/${name}` });
}

describe("the admin example", () => {
  test.each(["Dashboard", "Orders", "Settings"])("%s compiles fully", (name) => {
    const result = admin(name);
    expect(result.diagnostics).toEqual([]);
    expect(result.code).toMatchSnapshot();
    // Milestone 5 handlers, bindings and `pending()` need no client module.
    expect(result.client).toBeUndefined();
  });

  test.each(["Users", "AdminLayout"])("%s compiles fully, with a client module (milestone 6)", (name) => {
    const result = admin(name);
    expect(result.diagnostics).toEqual([]);
    expect(result.code).toMatchSnapshot();
    expect(result.client).toMatchSnapshot();
  });
});

function body(source: string, action = "go"): string {
  const { file } = parse(source, "T.whip");
  const declaration = file.server?.declarations.find((d) => d.kind === "Action" && d.name === action);
  if (declaration?.kind !== "Action") throw new Error("no action");
  return actionBody(declaration, fileNames(file)).code;
}

describe("action bodies", () => {
  test("state goes through the env record, locals and parameters keep their meaning", () => {
    const source = `@server
  state page = 1
  state form = { name: "" }

  action go(form: t.String())
    const next = page + 1
    page = next
    if (true) {
      let page = 0
      page++
    }
    ({ page } = { page: 3 })
    send({ page, form })
`;
    expect(body(source)).toBe(
      [
        "const next = $s.page + 1",
        "$s.page = next",
        "if (true) {",
        "  let page = 0",
        "  page++",
        "}",
        "({ page: $s.page } = { page: 3 })",
        "send({ page: $s.page, form })",
      ].join("\n"),
    );
  });

  test("a template literal keeps its own line breaks and spaces", () => {
    const source = "@server\n  state n = 1\n\n  action go()\n    log(`a\n  b ${n}`)\n    n = 2\n";
    const code = compileOrThrow(source, "T");
    expect(code).toContain("        log(`a\n  b ${$s.n}`)\n        $s.n = 2\n");
  });

  test("an empty action has an empty body", () => {
    expect(body("@server\n  action go()\n")).toBe("");
  });
});

describe("markup", () => {
  test("arguments are the values of the expressions as written, computed while rendering", () => {
    const code = compileOrThrow(
      "@server\n  load user = find()\n  action edit(id: t.Integer())\n\nbutton(on:click.stop={edit(user.id)}) Edit\n",
      "T",
    );
    expect(code).toContain(
      '$w.attr("data-w-on", ($w.json([{ event: "click", modifiers: ["stop"], action: "edit", args: [(user.id)] }])))',
    );
    expect(code).not.toMatch(/args: \[\(user\)\]/);
  });

  test("several handlers, a binding and pending() on one element", () => {
    const code = compileOrThrow(
      `@server
  state q: t.String() = ""
  action a()
  action b()

input(bind:value={ q } on:input.debounce.300ms={a()} on:change={b()} aria-busy={pending(a)} disabled={pending()})
`,
      "T",
    );
    expect(code).toContain(
      '<input" + $w.attr("value", (q)) + $w.attr("aria-busy", (false)) + $w.attr("disabled", (false)) + ' +
        '$w.attr("data-w-on", ($w.json([{ event: "input", modifiers: ["debounce.300ms"], action: "a", args: [] }, ' +
        '{ event: "change", modifiers: [], action: "b", args: [] }]))) + " data-w-bind=\\"value:q\\" ' +
        'data-w-pending=\\"aria-busy:a disabled:\\">',
    );
  });

  test("the definition lists exactly the server paths the template binds (decision 0320)", () => {
    const source = `@server
  state q: t.String() = ""
  state plain = 1
  state form: t.Object({ id: t.Integer(), name: t.String(), tags: t.Object({ a: t.String() }) }) = { id: 1, name: "", tags: { a: "" } }
  action a()

@client
  state open = false

input(bind:value={q})
input(type="checkbox" bind:checked={open})
@if plain > 0
  @for item in [1] key item
    input(bind:value={form.name})
@match plain
  @case 1
    input(bind:value={form.tags.a})
  @default
    input(bind:value={form.name})
`;
    expect(boundPaths(parse(source, "T.whip").file)).toEqual(["form.name", "form.tags.a", "q"]);
    expect(compileOrThrow(source, "T")).toContain('bindings: ["form.name","form.tags.a","q"],');
    // `form.id` is in the schema but bound nowhere, so the endpoint never accepts it.
    expect(boundPaths(parse(source, "T.whip").file)).not.toContain("form.id");
  });

  test("a binding on an element with a browser handler is listed too (decision 0887)", () => {
    const source = `@server
  state q: t.String() = ""
  action search()

input#q(bind:value={q} on:input={search()} on:keydown.window.slash.prevent={document.getElementById("q")?.focus()})
`;
    expect(compileOrThrow(source, "T")).toContain('bindings: ["q"],');
  });

  test("a bound select marks its option selected and a bound textarea writes its text (decision 0321)", () => {
    const code = compileOrThrow('@server\n  state s: t.String() = "a"\n\nselect(bind:value={s})\n  option a\n', "T");
    expect(code).toContain(
      '"<select data-w-bind=\\"value:s\\"><option" + $w.attr("selected", ($w.selected((s), "a"))) + ">a</option></select>"',
    );
    const area = compileOrThrow('@server\n  state s: t.String() = "a"\n\ntextarea(bind:value={s})\n', "T");
    expect(area).toContain('"<textarea data-w-bind=\\"value:s\\">" + $w.escape(s) + "</textarea>"');
  });

  test("options in blocks, nested paths and dynamic values; client state and an own selected are left alone", () => {
    const code = compileOrThrow(
      `@server
  state form: t.Nullable(t.Object({ role: t.String() })) = null
  state list = ["x"]

@client
  state pick = "b"

select(bind:value={form.role})
  optgroup(label="Roles")
    @for item in list key item
      option(value={item}) {item}
    option(selected) fixed
    option {list[0]} and more
select(bind:value={pick})
  option b
`,
      "T",
    );
    expect(code).toContain('$w.attr("selected", ($w.selected((form?.role), $w.str((item)))))');
    expect(code).toContain(
      '$w.selected((form?.role), (($w.str((list[0])) + " and more")).replace(/\\s+/g, " ").trim())',
    );
    expect(code.match(/\$w\.selected\(/g)?.length).toBe(2);
  });

  test("a spread element keeps working", () => {
    const code = compileOrThrow("@server\n  action a()\n\nbutton({...extra} on:click={a()}) x\n", "T");
    expect(code).toContain('["data-w-on", ($w.json([{ event: "click", modifiers: [], action: "a", args: [] }]))]');
  });

  test("props, state and loads are in scope where they have values", () => {
    const code = compileOrThrow(
      "@props\n  n: number = 2\n\n@server\n  state s = n\n  load l = s * n\n  action go()\n    s = n\n",
      "T",
    );
    expect(code).toContain("const { n = (2) } = $env.props as $Props;\n    const s = await (n);");
    expect(code).toContain("const { s } = $env.state;\n    const l = await (s * n);\n    return { l };");
    expect(code).toContain("const $s = $env.state;\n        $s.s = n");
  });

  test("actions live in a null-prototype record and odd names are quoted", () => {
    const code = compileOrThrow("@server\n  action go()\n", "T");
    expect(code).toContain("actions: Object.assign(Object.create(null) as Record<string, $w.LiveAction>, {");
    expect(code).toContain('import { t as $t } from "elysia";');
    expect(code).toContain("  live: $live,");
  });
});

describe("errors keys", () => {
  const keys = (source: string): string[] | null => failKeys(parse(source, "T.whip").file);

  test("are the literal keys of every fail()", () => {
    expect(
      keys(
        '@server\n  action a()\n    return fail({ name: "x", "e-mail": "y" })\n  action b()\n    fail({ list: "z" })\n',
      ),
    ).toEqual(["e-mail", "list", "name"]);
    expect(keys("@server\n  action a()\n")).toEqual([]);
  });

  test("are any string when a fail() hides them", () => {
    expect(keys("@server\n  action a()\n    return fail(problems)\n")).toBeNull();
    expect(keys("@server\n  action a()\n    check(fail)\n")).toBeNull();
    expect(keys("@server\n  action a()\n    fail({ [k]: 1 })\n")).toBeNull();
    expect(keys("@server\n  load x = fail({ ...o })\n")).toBeNull();
  });

  test("a local fail is not the built-in", () => {
    expect(keys("@server\n  action a()\n    const fail = (x: unknown) => x\n    fail(1)\n")).toEqual([]);
  });
});
