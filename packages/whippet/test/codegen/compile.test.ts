/**
 * The whole pipeline, parse -> analyze -> generate, on `.whip` fixtures: snapshots of the generated modules
 * and exact rendered HTML.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { compile, componentName } from "../../src/compiler/index";
import { loginHtml } from "./fixtures";
import { importComponent, writeModule } from "./load";

const FIXTURES = join(import.meta.dir, "fixtures");
const NAMES = ["Login", "StatTile", "StatusBadge", "Page"] as const;

const compileFixture = (name: string, dev = false) =>
  compile(readFileSync(join(FIXTURES, `${name}.whip`), "utf8"), {
    filename: `${name}.whip`,
    id: `test/fixtures/${name}`,
    dev,
  });

/** Compiles every fixture into one directory, so `.whip` imports between them resolve. */
function loadAll(): string {
  let dir: string | undefined;
  for (const name of NAMES) {
    const { code, diagnostics } = compileFixture(name);
    expect(diagnostics).toEqual([]);
    dir = writeModule(code, name, dir);
  }
  return dir ?? "";
}

describe("generated modules", () => {
  test.each(NAMES)("%s matches its snapshot", (name) => {
    expect(compileFixture(name).code).toMatchSnapshot();
  });

  test("output is deterministic", () => {
    for (const name of NAMES) expect(compileFixture(name).code).toBe(compileFixture(name).code);
  });

  test("dev mode adds source locations", () => {
    expect(compileFixture("Page", true).code).toContain("// Page.whip:");
    expect(compileFixture("Page").code).not.toContain("// Page.whip:");
  });
});

describe("rendering", () => {
  const dir = loadAll();

  test("Login.whip renders the exact expected HTML", async () => {
    const Login = await importComponent(dir, "Login");
    expect(Login.name).toBe("Login");
    expect(Login.id).toBe("test/fixtures/Login");
    expect(await Login.render({ error: null })).toBe(loginHtml(""));
    expect(await Login.render({ error: "Wrong email or password." })).toBe(
      loginHtml(`<p class="error" role="alert">Wrong email or password.</p>`),
    );
    expect(await Login.render({ error: `<script>alert("x")</script>` })).toBe(
      loginHtml(`<p class="error" role="alert">&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p>`),
    );
  });

  test("StatTile with and without a link", async () => {
    const StatTile = await importComponent(dir, "StatTile");
    expect(await StatTile.render({ label: "Orders", value: "1,204" })).toBe(
      `<div class="tile"><span class="label">Orders</span><strong>1,204</strong></div>`,
    );
    expect(await StatTile.render({ label: "Orders", value: "1", href: "javascript:alert(1)" })).toBe(
      `<div class="tile"><span class="label">Orders</span><strong>1</strong>` +
        `<a href="about:invalid#whippet-unsafe-url">View</a></div>`,
    );
  });

  test("StatusBadge matches each case", async () => {
    const StatusBadge = await importComponent(dir, "StatusBadge");
    expect(await StatusBadge.render({ status: "paid" })).toBe(
      `<span class="badge good"><span aria-hidden="true">✓</span>Paid</span>`,
    );
    expect(await StatusBadge.render({ status: "refunded" })).toBe(
      `<span class="badge critical"><span aria-hidden="true">↩</span>Refunded</span>`,
    );
  });

  test("Page: imports, local components, slots, loops, match, spread and styles", async () => {
    const Page = await importComponent(dir, "Page");
    const items = [
      { id: 1, name: "Ada <3", status: "paid" },
      { id: 2, name: "Bo", status: "pending" },
    ];
    expect(await Page.render({ title: "Hi", items, extra: { "data-x": "y" } })).toBe(
      `<main id="top" data-x="y" style="width: 50%"><h1>Hi</h1><p>2 items, shown below.</p>` +
        `<div class="tile"><span class="label">Items</span><strong>2</strong><a href="/items">View</a></div>` +
        `<section class="card plain"><h2>List</h2><ul>` +
        `<li data-index="0" aria-current="true">Ada &lt;3<span class="badge good"><span aria-hidden="true">✓</span>Paid</span></li>` +
        `<li data-index="1" aria-current="false">Bo<span class="badge warning"><span aria-hidden="true">◷</span>Pending</span></li>` +
        `</ul><a href="/more?page=2">More</a></section><p>Some</p></main>`,
    );
    expect(await Page.render({ title: "Empty", width: 10 })).toContain(
      `<main id="top" style="width: 10%" class="empty">`,
    );
    expect(await Page.render({ title: "Empty" })).toContain(`<ul><li>None yet.</li></ul>`);
  });
});

describe("errors", () => {
  test("any error leaves the code empty and reports every problem", () => {
    const result = compile(`@server\n  state n = 1\n\nbutton(on:click={n++}) Hi\nscript let x = {n}\n`, {
      filename: "Bad.whip",
      id: "Bad",
    });
    expect(result.code).toBe("");
    expect(result.diagnostics.map((d) => [d.code, d.span.start.line])).toEqual([
      ["WHIP9001", 1],
      ["WHIP9001", 4],
      ["WHIP4001", 5],
    ]);
  });

  test("@style compiles since milestone 4 (its own tests are in test/styles)", () => {
    const result = compile(`@style\n  .a { color: red }\n\np Hi\n`, { filename: "S.whip", id: "S" });
    expect(result.diagnostics).toEqual([]);
    expect(result.css).toMatch(/^\.a\[data-w-[0-9a-z]{7}\] \{ color: red \}$/);
  });

  test("parse errors stop code generation", () => {
    const result = compile("p\n\t| hi\n", { filename: "T.whip", id: "T" });
    expect(result.code).toBe("");
    expect(result.diagnostics.length).toBeGreaterThan(0);
  });
});

describe("componentName", () => {
  test("uses the base name without extension", () => {
    expect(componentName("examples/admin/views/Login.whip")).toBe("Login");
    expect(componentName("C:\\views\\Users.whip")).toBe("Users");
    expect(componentName("Plain")).toBe("Plain");
  });
});
