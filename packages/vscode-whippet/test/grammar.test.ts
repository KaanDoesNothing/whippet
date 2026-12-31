import { describe, expect, test } from "bun:test";
import { join, relative } from "node:path";
import { scopesOf, tokenize, type Line } from "./tokenize";

const root = join(import.meta.dir, "../../..");

/** Asserts that `text` on line `line` is one token whose innermost scope starts with `scope`. */
function expectScope(lines: readonly Line[], line: number, text: string, scope: string): void {
  const scopes = scopesOf(lines, line, text);
  if (scopes === undefined) {
    const found = lines[line]?.tokens.map((token) => token.text) ?? [];
    throw new Error(`No token ${JSON.stringify(text)} on line ${String(line)}; tokens: ${JSON.stringify(found)}`);
  }
  expect(scopes.at(-1) ?? "").toStartWith(scope);
}

/** Asserts that some scope of the token `text` starts with `scope`, for containers such as embedded TypeScript. */
function expectWithin(lines: readonly Line[], line: number, text: string, scope: string): void {
  const scopes = scopesOf(lines, line, text) ?? [];
  expect(scopes.some((name) => name.startsWith(scope))).toBe(true);
}

describe("sections", () => {
  test("@import embeds a TypeScript import", () => {
    const lines = tokenize('@import type { User } from "../db"');
    expectScope(lines, 0, "@", "keyword.control.directive");
    expectScope(lines, 0, "import", "keyword.control.import.ts");
    expectScope(lines, 0, "type", "keyword.control.type.ts");
    expectScope(lines, 0, "../db", "string.quoted.double.ts");
  });

  test("a multi-line @import stays TypeScript until its braces close", () => {
    const lines = tokenize('@import {\n  a,\n  b,\n} from "./x"\n\nh1 Hi');
    expectScope(lines, 1, "a", "variable.other.readwrite.alias.ts");
    expectScope(lines, 3, "from", "keyword.control.from.ts");
    expectScope(lines, 5, "h1", "entity.name.tag");
  });

  test("@props lines have a name, a TypeScript type and an optional default", () => {
    const lines = tokenize('@props\n  title: string\n  tone?: "note" | "warning" = "note"\n  count: number = 0');
    expectScope(lines, 0, "@props", "keyword.control.directive.section");
    expectScope(lines, 1, "title", "variable.parameter.prop");
    expectScope(lines, 1, "string", "support.type.primitive.ts");
    expectScope(lines, 2, "?", "keyword.operator.optional.ts");
    expectScope(lines, 2, "|", "keyword.operator.type.ts");
    expectScope(lines, 2, "=", "keyword.operator.assignment.ts");
    expectScope(lines, 3, "0", "constant.numeric");
  });

  test("a rest prop is `...` and a name (decision 0652)", () => {
    const lines = tokenize('@props\n  class: string = ""\n  ...attrs');
    expectScope(lines, 1, "class", "variable.parameter.prop");
    expectScope(lines, 2, "...", "keyword.operator.spread.ts");
    expectScope(lines, 2, "attrs", "variable.parameter.prop");
  });

  test("an event line is `on:`, a name and a detail type (decision 0671)", () => {
    const lines = tokenize("@props\n  open: boolean = false\n  on:openchange: boolean");
    expectScope(lines, 2, "on", "entity.other.attribute-name.namespace");
    expectScope(lines, 2, "openchange", "entity.other.attribute-name.event");
    expectScope(lines, 2, "boolean", "support.type.primitive.ts");
  });

  test("a `children:` line lists components, and `@children` takes an expression (decision 0690)", () => {
    const lines = tokenize("@props\n  children: MenuItem | MenuSeparator\n\nul\n  @children part.content");
    expectScope(lines, 1, "children", "variable.language.children");
    expectScope(lines, 1, "MenuItem", "entity.name.type.component");
    expectScope(lines, 1, "MenuSeparator", "entity.name.type.component");
    expectScope(lines, 4, "@children", "keyword.control.directive");
    expectScope(lines, 4, "content", "variable.other.property.ts");
  });

  test("a dynamic tag is an expression in braces (decision 0673)", () => {
    const lines = tokenize('{as}.btn(class="x") Go');
    expectScope(lines, 0, "as", "variable.other.readwrite.ts");
    expectScope(lines, 0, "btn", "entity.other.attribute-name.class");
    expectScope(lines, 0, "class", "entity.other.attribute-name");
  });

  test("@server declarations: guard, state with a schema or a type, load and action", () => {
    const lines = tokenize(
      [
        "@server",
        "  guard requireUser(ctx)",
        '  state draft: t.String({ maxLength: 200 }) = ""',
        '  state sort: "name" | "email" = "name"',
        "  state page = 1",
        "  load todos = listTodos(ctx.user!.id, page)",
        "  action add(id: t.Integer())",
        '    if (draft.trim() === "") return fail({ draft: "Enter a task." })',
        '    draft = ""',
        "",
        "p {page}",
      ].join("\n"),
    );
    expectScope(lines, 0, "@server", "keyword.control.directive.section");
    expectScope(lines, 1, "guard", "storage.type.guard");
    expectScope(lines, 1, "requireUser", "entity.name.function.ts");
    expectScope(lines, 2, "state", "storage.type.state");
    expectScope(lines, 2, "draft", "variable.other.state");
    expectScope(lines, 2, "String", "entity.name.function.ts");
    expectWithin(lines, 2, "String", "meta.schema");
    expectScope(lines, 3, '"', "punctuation.definition.string.begin.ts");
    expectScope(lines, 3, "|", "keyword.operator.type.ts");
    expectScope(lines, 4, "1", "constant.numeric");
    expectScope(lines, 5, "load", "storage.type.load");
    expectScope(lines, 5, "todos", "variable.other.load");
    expectScope(lines, 6, "action", "storage.type.action");
    expectScope(lines, 6, "add", "entity.name.function.action");
    expectScope(lines, 6, "id", "variable.parameter");
    expectScope(lines, 6, "Integer", "entity.name.function.ts");
    expectScope(lines, 7, "if", "keyword.control.conditional.ts");
    expectScope(lines, 7, "return", "keyword.control.flow.ts");
    expectScope(lines, 8, "draft", "variable.other.readwrite.ts");
    expectScope(lines, 10, "p", "entity.name.tag");
  });

  test("a multi-line schema ends at its default value", () => {
    const lines = tokenize("@server\n  state form: t.Nullable(t.Object({\n    id: t.Integer(),\n  })) = null");
    expectScope(lines, 2, "id", "meta.object-literal.key.ts");
    expectScope(lines, 3, "=", "keyword.operator.assignment.ts");
    expectScope(lines, 3, "null", "constant.language.null.ts");
  });

  test("@client holds state", () => {
    const lines = tokenize("@client\n  state menuOpen = false");
    expectScope(lines, 0, "@client", "keyword.control.directive.section");
    expectScope(lines, 1, "state", "storage.type.state");
    expectScope(lines, 1, "false", "constant.language.boolean.false.ts");
  });

  test("@client holds store lines", () => {
    const lines = tokenize("@client\n  store cart\n  state open = false");
    expectScope(lines, 1, "store", "storage.type.store");
    expectScope(lines, 1, "cart", "variable.other.store");
    expectScope(lines, 2, "state", "storage.type.state");
  });

  test("@client holds fetch lines", () => {
    const lines = tokenize("@client\n  fetch posts: Post[] = `/api/posts`, { lazy: true }");
    expectScope(lines, 1, "fetch", "storage.type.fetch");
    expectScope(lines, 1, "posts", "variable.other.fetch");
    expectScope(lines, 1, "Post", "entity.name.type.ts");
    expectScope(lines, 1, "true", "constant.language.boolean.true.ts");
  });

  test("@route takes params, query and loads", () => {
    const lines = tokenize("@route\n  params: t.Object({ id: t.Integer() })\n  load user = findUser(params.id)");
    expectScope(lines, 0, "@route", "keyword.control.directive.section");
    expectScope(lines, 1, "params", "variable.parameter.route");
    expectScope(lines, 2, "load", "storage.type.load");
  });

  test("@style embeds CSS by default and SCSS, Sass or Less on request", () => {
    const css = tokenize("@style\n  .card { padding: 1rem }\n\n.card");
    expectScope(css, 0, "@style", "keyword.control.directive.section");
    expectWithin(css, 1, "padding", "meta.embedded.block.css");
    expectScope(css, 1, "padding", "support.type.property-name.css");
    expectScope(css, 3, "card", "entity.other.attribute-name.class.whip");

    const scss = tokenize("@style scss global\n  $gap: 1rem;\n  .card { &:hover { color: red } }");
    expectScope(scss, 0, "scss", "constant.other.language");
    expectScope(scss, 0, "global", "storage.modifier.global");
    expectWithin(scss, 1, "$gap", "meta.embedded.block.scss");
    expectScope(scss, 1, "$gap", "variable.scss");

    expectWithin(tokenize("@style less\n  .a { color: red }"), 1, "color", "meta.embedded.block.less");
    expectWithin(tokenize("@style sass\n  .a\n    color: red"), 2, "color", "meta.embedded.block.sass");
  });

  test("an unindented line ends a section", () => {
    const lines = tokenize("@client\n  state open = false\nbutton(on:click={open = !open}) Toggle");
    expectScope(lines, 2, "button", "entity.name.tag");
    expect(scopesOf(lines, 2, "button")).not.toContain("meta.section.client.whip");
  });
});

describe("markup", () => {
  test("elements, classes and ids", () => {
    const lines = tokenize("section.panel.scroll#main\n.card\n#app");
    expectScope(lines, 0, "section", "entity.name.tag");
    expectScope(lines, 0, "panel", "entity.other.attribute-name.class");
    expectScope(lines, 0, "scroll", "entity.other.attribute-name.class");
    expectScope(lines, 0, "main", "entity.other.attribute-name.id");
    expectScope(lines, 1, "card", "entity.other.attribute-name.class");
    expectScope(lines, 2, "app", "entity.other.attribute-name.id");
  });

  test("components are capitalized", () => {
    const lines = tokenize('StatTile(label="Revenue" value={total})\n  @slot footer\n    p Hi');
    expectScope(lines, 0, "StatTile", "support.class.component");
    expectScope(lines, 0, "label", "entity.other.attribute-name");
    expectScope(lines, 1, "@slot", "keyword.control.directive");
    expectScope(lines, 1, "footer", "variable.other.slot");
  });

  test("inline text, interpolation, escapes and literal HTML", () => {
    const lines = tokenize("p Hello {user.name}, use <code>\\{</code> &amp; more");
    expectScope(lines, 0, "Hello ", "meta.text");
    expectScope(lines, 0, "{", "punctuation.section.embedded.begin");
    expectScope(lines, 0, "user", "variable.other.object.ts");
    expectWithin(lines, 0, "user", "meta.embedded.expression.ts");
    expectScope(lines, 0, "code", "entity.name.tag.html");
    expectScope(lines, 0, "\\{", "constant.character.escape");
    expectScope(lines, 0, "&amp;", "constant.character.entity.html");
  });

  test("a space before the parenthesis makes it text", () => {
    const lines = tokenize("p (note)");
    expectScope(lines, 0, "(note)", "meta.text");
  });

  test("| text lines", () => {
    const lines = tokenize("label\n  | Search {q}");
    expectScope(lines, 1, "|", "punctuation.definition.text");
    expectScope(lines, 1, "q", "variable.other.readwrite.ts");
  });

  test("text blocks: every deeper line is text, even ones that look like markup", () => {
    const lines = tokenize(
      'p.\n  First line {name}\n  @if not a directive\n  // not a comment\n\np(class="x").\n  Two\nh2 After',
    );
    expectScope(lines, 0, "p", "entity.name.tag");
    expectScope(lines, 0, ".", "punctuation.definition.text-block");
    expectWithin(lines, 1, "  First line ", "meta.text.block");
    expectScope(lines, 1, "name", "variable.other.readwrite.ts");
    expectScope(lines, 2, "  @if not a directive", "meta.text.block");
    expectScope(lines, 3, "  // not a comment", "meta.text.block");
    expectScope(lines, 5, "class", "entity.other.attribute-name");
    expectScope(lines, 5, ".", "punctuation.definition.text-block");
    expectScope(lines, 6, "  Two", "meta.text.block");
    expectScope(lines, 7, "h2", "entity.name.tag");
  });

  test("// comments", () => {
    const lines = tokenize("// A note\ndiv\n  // Indented note");
    expectScope(lines, 0, "//", "punctuation.definition.comment");
    expectWithin(lines, 0, " A note", "comment.line.double-slash");
    expectScope(lines, 2, "//", "punctuation.definition.comment");
  });
});

describe("attributes", () => {
  test("quoted values with interpolation, expressions, shorthand and spreads", () => {
    const lines = tokenize('a(href="/u/{id}" title={t} {name} {...attrs} required)');
    expectScope(lines, 0, "href", "entity.other.attribute-name");
    expectScope(lines, 0, "/u/", "string.quoted.double");
    expectScope(lines, 0, "id", "variable.other.readwrite.ts");
    expectScope(lines, 0, "t", "variable.other.readwrite.ts");
    expectScope(lines, 0, "name", "variable.other.readwrite.ts");
    expectScope(lines, 0, "...", "keyword.operator.spread");
    expectScope(lines, 0, "required", "entity.other.attribute-name");
  });

  test("on:event.modifiers holds statements", () => {
    const lines = tokenize("input(on:input.debounce.300ms={filter(); page = 1} on:keydown.enter.prevent={save()})");
    expectScope(lines, 0, "on", "entity.other.attribute-name.namespace");
    expectScope(lines, 0, "input", "entity.name.tag");
    expectScope(lines, 0, "debounce", "storage.modifier.event");
    expectScope(lines, 0, "300ms", "constant.numeric.timing");
    expectScope(lines, 0, "filter", "entity.name.function.ts");
    expectScope(lines, 0, ";", "punctuation.terminator.statement.ts");
    expectScope(lines, 0, "keydown", "entity.other.attribute-name.event");
    expectScope(lines, 0, "prevent", "storage.modifier.event");
  });

  test("key combinations: system keys such as mod stand apart from key names", () => {
    const lines = tokenize('button(on:keydown.window.mod.shift.k.prevent={open = true} data-shortcut="Search") Search');
    expectScope(lines, 0, "mod", "storage.modifier.key");
    expectScope(lines, 0, "shift", "storage.modifier.key");
    expectScope(lines, 0, "window", "storage.modifier.event");
    expectScope(lines, 0, "k", "storage.modifier.event");
  });

  test("bind:, show, .class toggles and style:prop", () => {
    const lines = tokenize("input(bind:value={q} show={open} .active={on} style:height={h} style:--gap={g})");
    expectScope(lines, 0, "bind", "entity.other.attribute-name.namespace");
    expectScope(lines, 0, "value", "entity.other.attribute-name.bind");
    expectScope(lines, 0, "show", "entity.other.attribute-name.show");
    expectScope(lines, 0, "active", "entity.other.attribute-name.class");
    expectScope(lines, 0, "height", "support.type.property-name.css");
    expectScope(lines, 0, "--gap", "support.type.property-name.css");
  });

  test("transition:, in:, out: and animate:", () => {
    const lines = tokenize('li(transition:fade in:fly={{ y: 8 }} out:css="toast" animate:flip)');
    expectScope(lines, 0, "transition", "entity.other.attribute-name.namespace");
    expectScope(lines, 0, "fade", "entity.other.attribute-name.transition");
    expectScope(lines, 0, "fly", "entity.other.attribute-name.transition");
    expectScope(lines, 0, "css", "entity.other.attribute-name.transition");
    expectScope(lines, 0, "flip", "entity.other.attribute-name.transition");
  });

  test("attribute lists continue over several lines, with comments", () => {
    const lines = tokenize('button(\n  type="button"\n  // why\n  on:click={open = !open}\n) Menu');
    expectScope(lines, 1, "type", "entity.other.attribute-name");
    expectScope(lines, 2, "//", "punctuation.definition.comment");
    expectScope(lines, 3, "click", "entity.other.attribute-name.event");
    expectScope(lines, 4, ")", "punctuation.definition.attributes.end");
    expectScope(lines, 4, "Menu", "meta.text");
  });

  test("quotes inside an interpolated expression do not end the attribute", () => {
    const lines = tokenize('span(class="badge-{tone ?? "neutral"}") Hi');
    expectScope(lines, 0, "neutral", "string.quoted.double.ts");
    expectScope(lines, 0, "Hi", "meta.text");
  });
});

describe("directives", () => {
  test("control flow embeds TypeScript expressions", () => {
    const lines = tokenize(
      [
        "@if user.admin",
        "  p A",
        "@else if user",
        "  p B",
        "@else",
        "  p C",
        "@match status",
        '  @case "paid"',
        "    p Paid",
        "  @default",
        "    p Other",
      ].join("\n"),
    );
    expectScope(lines, 0, "@if", "keyword.control.directive");
    expectScope(lines, 0, "user", "variable.other.object.ts");
    expectScope(lines, 2, "@else if", "keyword.control.directive");
    expectScope(lines, 4, "@else", "keyword.control.directive");
    expectScope(lines, 6, "@match", "keyword.control.directive");
    expectScope(lines, 7, "@case", "keyword.control.directive");
    expectScope(lines, 7, "paid", "string.quoted.double.ts");
    expectScope(lines, 9, "@default", "keyword.control.directive");
  });

  test("@for with index, in, key and @empty", () => {
    const lines = tokenize("@for item, i in obj.key key item.id\n  li {item}\n@empty\n  li None");
    expectScope(lines, 0, "@for", "keyword.control.directive");
    expectScope(lines, 0, "item", "variable.other.loop");
    expectScope(lines, 0, "i", "variable.other.loop.index");
    expectScope(lines, 0, "in", "keyword.control.in");
    expectScope(lines, 2, "@empty", "keyword.control.directive");
    // `.key` is a property, not the `key` keyword (decision 0010).
    expect(lines[0]?.tokens.filter((token) => token.text === "key")).toHaveLength(2);
    expect(lines[0]?.tokens.filter((token) => token.scopes.at(-1) === "keyword.control.key.whip")).toHaveLength(1);
  });

  test("@let, @html, @component, @children, @render, @doctype and @whippetHead", () => {
    const lines = tokenize(
      [
        "@let total = items.length",
        "// Trusted: rendered from our own Markdown.",
        "@html page.body",
        '@component Badge(label: string, tone: "good" | "bad" = "good")',
        "  span {label}",
        "@children",
        "@render footer",
        "@doctype",
        "@whippetHead",
      ].join("\n"),
    );
    expectScope(lines, 0, "@let", "keyword.control.directive");
    expectScope(lines, 0, "total", "variable.other.let");
    expectScope(lines, 0, "length", "support.variable.property.ts");
    expectScope(lines, 2, "@html", "keyword.control.directive");
    expectScope(lines, 2, "body", "variable.other.property.ts");
    expectScope(lines, 3, "Badge", "entity.name.type.component");
    expectScope(lines, 3, "label", "variable.parameter");
    expectScope(lines, 3, "string", "support.type.primitive.ts");
    expectScope(lines, 3, "good", "string.quoted.double.ts");
    expectScope(lines, 5, "@children", "keyword.control.directive");
    expectScope(lines, 6, "footer", "variable.other.slot");
    expectScope(lines, 7, "@doctype", "keyword.control.directive");
    expectScope(lines, 8, "@whippetHead", "keyword.control.directive");
  });

  test("@let continues until its brackets close", () => {
    const lines = tokenize('@let links = [\n  { href: "/" },\n] as const\np Next');
    expectScope(lines, 1, "href", "meta.object-literal.key.ts");
    expectScope(lines, 2, "as", "keyword.control.as.ts");
    expectScope(lines, 3, "p", "entity.name.tag");
  });
});

/** Innermost scopes that only say "somewhere inside X", which means the grammar did not recognize the line. */
const CONTAINERS = /^(source\.whip|meta\.(section|tag|component|attributes|directive|parameters)\.[\w.]*)$/;

const files: string[] = [];
for (const dir of ["examples/admin/views", "apps/docs/src"]) {
  for await (const file of new Bun.Glob("**/*.whip").scan({ cwd: join(root, dir) })) files.push(join(root, dir, file));
}

describe("real files", () => {
  test("there are files to check", () => {
    expect(files.length).toBeGreaterThan(20);
  });

  test.each(files.map((file) => [relative(root, file).replaceAll("\\", "/"), file]))(
    "%s: every line starts with a recognized token",
    async (_name, file) => {
      const lines = tokenize(await Bun.file(file).text());
      const unrecognized = lines.flatMap((line, index) => {
        const first = line.tokens.find((token) => token.text.trim() !== "");
        if (first === undefined) return [];
        return CONTAINERS.test(first.scopes.at(-1) ?? "") ? [`${String(index + 1)}: ${line.text}`] : [];
      });
      expect(unrecognized).toEqual([]);
    },
  );
});

describe("@markdown blocks", () => {
  test("the directive is a keyword and the indented lines are Markdown text with interpolation", () => {
    const lines = tokenize("section\n  @markdown\n    # Hello {user.name}\n\n    // still text\n  p after");
    expectScope(lines, 1, "@markdown", "keyword.control.directive");
    expectWithin(lines, 2, "    # Hello ", "meta.text.markdown");
    expectScope(lines, 2, "{", "punctuation.section.embedded.begin");
    expectWithin(lines, 4, "    // still text", "meta.text.markdown");
    expectScope(lines, 5, "p", "entity.name.tag");
  });
});
