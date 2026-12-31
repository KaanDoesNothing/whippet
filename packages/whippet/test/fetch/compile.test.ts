/**
 * The compiler side of `fetch` lines and client-rendered blocks (decisions 0500 to 0502): parsing, the checks and
 * their codes, where blocks go, and what the client module and the server module get.
 */
import { describe, expect, test } from "bun:test";
import { compile, type CompileResult } from "../../src/compiler/index";
import { parse } from "../../src/compiler/parser";

function compiled(source: string, filename = "Posts.whip"): CompileResult {
  return compile(source, { filename, id: "test/Posts" });
}

/** `CODE line:column message` for every diagnostic. */
function problems(source: string): string[] {
  return compiled(source).diagnostics.map(
    (d) => `${d.code} ${String(d.span.start.line)}:${String(d.span.start.column)} ${d.message}`,
  );
}

function ok(source: string): CompileResult {
  const result = compiled(source);
  if (result.diagnostics.length > 0) throw new Error(result.diagnostics.map((d) => d.message).join("\n"));
  return result;
}

/** Generated code with its string escapes removed, so assertions read like the HTML. */
function plain(code: string | undefined): string {
  return (code ?? "").replaceAll(String.fromCharCode(92), "");
}

const POSTS = [
  "@props",
  "  title: string",
  "",
  "@client",
  "  state page = 1",
  '  fetch posts: { id: number; title: string }[] = `/api/posts?page=${page}`, { pick: ["id", "title"] }',
  "",
  "h1 {title}",
  "@if posts.pending",
  "  p Loading",
  "@else if posts.error",
  "  p.error {posts.error.message}",
  "@else",
  "  ul",
  "    @for post in posts.data key post.id",
  "      li",
  "        button(on:click={page = post.id}) {post.title} {title}",
  "",
].join("\n");

describe("parsing", () => {
  test("a fetch line with a type and options", () => {
    const { file, diagnostics } = parse(
      "@client\n  fetch posts: Post[] = `/api/posts?page=${page}`, { lazy: true }\n\np a\n",
      "A.whip",
    );
    expect(diagnostics).toEqual([]);
    const line = file.client?.fetches[0];
    expect([line?.name, line?.type?.code, line?.url.code, line?.options?.code]).toEqual([
      "posts",
      "Post[]",
      "`/api/posts?page=${page}`",
      "{ lazy: true }",
    ]);
  });

  test("a comma inside the URL's brackets does not start the options", () => {
    const { file } = parse('@client\n  fetch a = url("/x", 1)\n\np a\n', "A.whip");
    expect([file.client?.fetches[0]?.url.code, file.client?.fetches[0]?.options]).toEqual(['url("/x", 1)', null]);
  });

  test("a missing URL, options that are not an object, and an unknown keyword", () => {
    const found = problems('@client\n  fetch a\n  fetch b = "/b", lazy\n  fetsh c = 1\n\np a\n');
    expect(found[0]).toBe("WHIP2008 2:3 `fetch a` needs a URL after `=`.");
    expect(found[1]).toBe("WHIP2008 3:17 The options of a `fetch` line are one object literal after the URL.");
    expect(found[2]).toStartWith("WHIP2008 4:3");
  });
});

describe("checks", () => {
  test("unknown options, wrong literal values and a pick that is not names (WHIP3025)", () => {
    const found = problems(
      '@client\n  fetch a = "/a", { lazzy: true, dedupe: "never", credentials: "all", pick: [1], server: "no" }\n\np {a.data}\n',
    );
    expect(found.map((line) => line.split(" ")[0])).toEqual([
      "WHIP3025",
      "WHIP3025",
      "WHIP3025",
      "WHIP3025",
      "WHIP3025",
    ]);
    expect(found[0]).toContain("Did you mean `lazy`?".slice(0, 0));
    expect(found[1]).toContain('`dedupe` of a `fetch` line is "cancel" or "defer".');
  });

  test("timeout is an option (decision 0816)", () => {
    expect(problems('@client\n  fetch a = "/a", { timeout: "30s" }\n\np {a.data}\n')).toEqual([]);
  });

  test("options with computed names are refused", () => {
    expect(problems('@client\n  fetch a = "/a", { ["lazy"]: true }\n\np {a.data}\n')[0]).toContain(
      "The options of a `fetch` line need plain names",
    );
  });

  test("assigning the result is WHIP3009; its fields may change", () => {
    expect(
      problems('@client\n  fetch a = "/a"\n\nbutton(on:click={a = null}) x\nbutton(on:click={a.data = []}) y\n'),
    ).toEqual(["WHIP3009 4:18 `a` is the result of a `fetch` line: the runtime fills it, so it cannot be assigned."]);
  });

  test("components, @html and @children cannot be in a client block (WHIP3026)", () => {
    const found = problems(
      '@import Card from "./Card.whip"\n\n@client\n  state open = false\n\n@if open\n  Card\n  @html "<b>x</b>"\n',
    );
    expect(found.map((line) => line.split(" ").slice(0, 2).join(" "))).toEqual(["WHIP3026 7:3", "WHIP3026 8:3"]);
    expect(found[0]).toContain("A component cannot be rendered in the browser");
  });

  test("client values in @let still run on the server (WHIP3015)", () => {
    expect(problems("@client\n  state n = 1\n\n@let twice = n * 2\np {twice}\n")[0]).toStartWith("WHIP3015 4:14");
  });

  test("a client @for in a live component needs a key (WHIP3008)", () => {
    const found = problems(
      "@server\n  state x = 1\n\n@client\n  state items = [1, 2]\n\nul\n  @for item in items\n    li {item}\n",
    );
    expect(found[0]).toStartWith("WHIP3008");
  });
});

/** Generated code with the range comments' `$w.raw(...)` calls joined into the HTML around them (decision 0593). */
function markers(code: string | undefined): string {
  return plain(code)
    .replaceAll('")) + $w.raw(("', "")
    .replaceAll('" + $w.raw(("', "")
    .replaceAll('")) + "', "")
    .replaceAll('$o += $w.raw(("', '$o += "')
    .replaceAll('"));', '";');
}

describe("blocks", () => {
  test("a block that is the only content of an element is held by it; others get a wrapper", () => {
    const code = plain(ok(POSTS).code);
    expect(code).toContain('<div data-w-wrap="true" data-w-block="3"');
    expect(code).toContain('$w.attr("data-w-cap", ($w.json({ "title": (title) })))');
    const held = plain(ok("@client\n  state items = [1]\n\nul.list\n  @for item in items\n    li {item}\n").code);
    expect(held).toContain('<ul class="list" data-w-block="0"');
  });

  test("in a list with other items, a block sits between comments and the list holds it (decision 0593)", () => {
    const source = [
      "@props",
      "  label: string",
      "",
      "@client",
      "  state items = [1]",
      "",
      "p Intro",
      "ul",
      "  li First",
      "  @for item in items",
      "    li(on:click={items = [...items, label.length]}) {item}",
      "  li Last",
      "",
    ].join("\n");
    const code = markers(ok(source).code);
    // The component's root wraps `p` and `ul`; the block itself has no wrapper.
    expect(code).not.toContain('data-w-wrap="true" data-w-block');
    expect(code).toContain('<ul data-w-ranges="1"" + $w.attr("data-w-cap"');
    expect(code).toContain('$w.json({ "label.length": (label.length) })');
    expect(code).toContain("<li>First</li><!--w:1-->");
    expect(code).toContain("<!--/w:1--><li>Last</li></ul>");
  });

  test("rows in a table body and options in a select get ranges too, two in one element", () => {
    const table = [
      "@client",
      "  state rows = [1]",
      "  state extra = false",
      "",
      "table",
      "  tbody",
      "    tr",
      "      th Head",
      "    @for row in rows",
      "      tr",
      "        td {row}",
      "    @if extra",
      "      tr",
      "        td Extra",
      "select",
      "  option Pick",
      "  @for row in rows",
      "    option {row}",
      "",
    ].join("\n");
    const code = markers(ok(table).code);
    expect(code).toContain('<tbody data-w-ranges="0 1">');
    expect(code).toContain("<tr><th>Head</th></tr><!--w:0-->");
    expect(code).toContain("<!--/w:0--><!--w:1-->");
    expect(code).toContain('<select data-w-ranges="2"><option>Pick</option><!--w:2-->');
  });

  test("a list with an @let keeps the wrapper, since the @let does not exist where the list's attributes are", () => {
    const source =
      "@client\n  state items = [1]\n\nul\n  @let base = 2\n  li {base}\n  @for item in items\n    li {item}\n";
    expect(plain(ok(source).code)).toContain('<div data-w-wrap="true" data-w-block="0"');
  });

  test("the client module renders the block with the same escaping, reading the scope", () => {
    const client = ok(POSTS).client ?? "";
    expect(client).toContain('import * as $w from "whippet:template";');
    expect(client).toContain('import { fetches as $fetches } from "whippet:fetch";');
    expect(client).toContain(
      'setup: ($$r: Parameters<typeof $fetches>[0]) => $fetches($$r, [{ name: "posts", url: 0, options: 1 }]),',
    );
    expect(client).toContain("for (const post of ($$s.state.posts.data))");
    expect(client).toContain('$w.escape(($$s.cap("title")))');
    // A handler in the block captures the item's own value on its element, while the block renders.
    expect(client).toContain('$w.attr("data-w-cap", ($w.json({ "post.id": (post.id) })))');
    expect(client).toContain('$$s.state.page = $$s.cap("post.id")');
  });

  test("the server runs the fetch line for the first render, with the URL and options as written", () => {
    expect(ok(POSTS).code).toContain(
      'const posts = await $w.fetchData<{ id: number; title: string }[]>({ id: "test/Posts", name: "posts", url: () => (`/api/posts?page=${page}`), options: () => ({ pick: ["id", "title"] }) });',
    );
  });

  test("server values a fetch URL reads are captured on the root", () => {
    const { code, client } = ok(
      "@props\n  id: number\n\n@client\n  fetch user = `/api/users/${id}`\n\np {user.data}\n",
    );
    expect(code).toContain('$w.attr("data-w-cap", ($w.json({ "id": (id) })))');
    expect(client).toContain('($$s) => (`/api/users/${$$s.cap("id")}`)');
  });

  test("a keyed block in a live component writes its key once", () => {
    const { code } = ok(
      "@server\n  state x = 1\n\n@client\n  state items = [1, 2]\n\nul\n  @for item in items key item\n    li {item}\n",
    );
    expect(code.match(/data-w-key/g)?.length).toBe(1);
  });

  test("show, bindings, class toggles, @let, @match and transitions inside a block render in the browser", () => {
    const client = plain(
      ok(
        [
          "@client",
          "  state items = [{ id: 1, on: true, kind: 1 }]",
          '  state draft = ""',
          "",
          "ul",
          "  @for item in items key item.id",
          "    li(show={item.on} .on={item.on} transition:fade)",
          "      @let label = item.id + 1",
          "      input(bind:value={draft} title={label})",
          "      @match item.kind",
          "        @case 1",
          "          b one",
          "        @default",
          "          i other",
          "",
        ].join("\n"),
      ).client,
    );
    expect(client).toContain('$w.attr("hidden", (!(item.on)))');
    expect(client).toContain('$w.attr("value", ($$s.state.draft))');
    expect(client).toContain('data-w-bind="value:draft"');
    expect(client).toContain("const label = (item.id + 1);");
    expect(client).toContain("switch (item.kind)");
    expect(client).toContain('data-w-transition="[&quot;fade&quot;]"');
  });
});

describe("more forms", () => {
  test("a missing URL before the options, a missing type, quoted option names, options that are not one object", () => {
    const found = problems(
      '@client\n  fetch a = , { lazy: true }\n  fetch b: = "/b"\n  fetch c = "/c", { "lazy": 1 }\n\np x\n',
    );
    expect(found.map((line) => line.split(" ").slice(0, 2).join(" "))).toEqual([
      "WHIP2008 2:11",
      "WHIP2008 3:10",
      "WHIP3025 4:29",
    ]);
    expect(problems('@client\n  fetch d = "/d", { a: 1 } || { b: 2 }\n\np x\n')[0]).toContain(
      "The options of a `fetch` line must be an object literal.",
    );
  });

  test("dialogs, spreads, style properties, quoted values and animate:flip inside a block", () => {
    const client = plain(
      ok(
        [
          "@client",
          '  state items = [{ id: 1, color: "red" }]',
          "",
          "ul",
          "  @for item in items key item.id",
          '    li({...{ id: "x" }} style:color={item.color} title="Item {item.id}" animate:flip={{ duration: 100 }})',
          "      dialog(modal) Hi",
          "",
        ].join("\n"),
      ).client,
    );
    // The second argument names the root that owns forwarded handlers (decision 0672).
    expect(client).toContain('$w.spread(({ id: "x" }), $$p)');
    expect(client).toContain("item.color");
    expect(client).toContain('$w.text(["Item ", ""], [(item.id)])');
    expect(client).toContain("data-w-flip");
    expect(client).toContain("data-w-modal");
  });
});
