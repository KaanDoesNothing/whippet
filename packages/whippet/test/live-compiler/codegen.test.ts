/**
 * The compiled shape of live components (decisions 0170 and 0171): snapshots of the admin example's live views,
 * and the details of action bodies, captured arguments and runtime attributes.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { compile } from "../../src/compiler/index";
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

  test("select and textarea get their value from the runtime, not an attribute", () => {
    const code = compileOrThrow('@server\n  state s: t.String() = "a"\n\nselect(bind:value={s})\n  option a\n', "T");
    expect(code).toContain('"<select data-w-bind=\\"value:s\\"><option>a</option></select>"');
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
