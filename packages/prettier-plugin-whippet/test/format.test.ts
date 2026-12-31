/**
 * Canonical printing of each construct. Every case also checks that formatting again changes nothing and that
 * the meaning is kept.
 */
import { describe, expect, test } from "bun:test";
import { WhippetSyntaxError } from "../src/index";
import { expectSameMeaning, format } from "./helpers";

/** Formats `input`, expects `expected`, and checks idempotence and meaning. */
async function formatsTo(input: string, expected: string, printWidth = 120): Promise<void> {
  const once = await format(input, { printWidth });
  expect(once).toBe(expected);
  expect(await format(once, { printWidth })).toBe(once);
  await expectSameMeaning(input, once);
}

describe("markup", () => {
  test("attributes are separated by one space, with code inside braces formatted", async () => {
    await formatsTo('a(  href="/x"   title={ t+1 } ) Go\n', 'a(href="/x" title={t + 1}) Go\n');
  });

  test("every kind of attribute", async () => {
    await formatsTo(
      "button(on:click={a();b=1} .on={ x } style:height={h} bind:value={ v } {...rest} {title} disabled)\n",
      "button(on:click={a(); b = 1} .on={x} style:height={h} bind:value={v} {...rest} {title} disabled)\n",
    );
  });

  test("quoted values use double quotes unless the text holds one", async () => {
    await formatsTo(
      `p(title='Hi {name}' data-x='say "hi"' class="badge-{tone ?? "neutral"}")\n`,
      `p(title="Hi {name}" data-x='say "hi"' class="badge-{tone ?? 'neutral'}")\n`,
    );
  });

  test("literal text, escapes and HTML in text are kept exactly", async () => {
    await formatsTo("p   a \\{ b }  <b>{ x }</b>\n", "p   a \\{ b }  <b>{x}</b>\n");
  });

  test("empty attribute lists are dropped on elements and kept on component calls", async () => {
    await formatsTo("div()\nCard()\n", "div\nCard()\n");
  });

  test("a list that does not fit breaks one attribute per line", async () => {
    await formatsTo(
      'button.primary(type="submit" disabled={pending(save)}) Save\n',
      'button.primary(\n  type="submit"\n  disabled={pending(save)}\n) Save\n',
      30,
    );
  });

  test("a list written over several lines stays that way", async () => {
    const text = 'button(\n  type="button"\n  on:click={open()}\n) Menu\n';
    await formatsTo(text, text);
    await formatsTo(
      'button(type="button"\n    on:click={open()}) Menu\n',
      'button(type="button" on:click={open()}) Menu\n',
    );
  });

  test("a handler written over several lines stays a block, one statement per line (decision 0590)", async () => {
    await formatsTo(
      "div\n  button(on:click={a = 1;\n      b( {x:1,\n  y:2} )}) Go\n",
      "div\n  button(\n    on:click={\n      a = 1;\n      b({ x: 1, y: 2 });\n    }\n  ) Go\n",
    );
    // Without semicolons, joining the lines would change the meaning: `a = 1 b()` does not parse.
    await formatsTo(
      "button(\n  on:click={\n    a = 1\n    b()\n  }\n) Go\n",
      "button(\n  on:click={\n    a = 1;\n    b();\n  }\n) Go\n",
    );
  });

  test("a multi-line handler keeps its comments and template literals, and breaks long lines", async () => {
    await formatsTo(
      "button(\n  on:click={\n    // why\n    log(`a\nb`)\n  }\n) Go\n",
      "button(\n  on:click={\n    // why\n    log(`a\nb`);\n  }\n) Go\n",
    );
    await formatsTo(
      "ul\n  li\n    button(on:keydown={\n  if (ok) send(first, second, third)\n}) Go\n",
      "ul\n  li\n    button(\n      on:keydown={\n        if (ok)\n          send(\n            first,\n            second,\n            third,\n          );\n      }\n    ) Go\n",
      30,
    );
  });

  test("with code formatting off, a multi-line handler stays exactly as written", async () => {
    const text = "button(\n  on:click={a = 1;\n      b()}\n) Go\n";
    expect(await format(text, { embeddedLanguageFormatting: "off" })).toBe(text);
  });

  test("comments in an attribute list are kept, trailing ones on their line", async () => {
    await formatsTo(
      'a(href="/" // first\n      // own line\n  title="t") Go\n',
      'a(\n  href="/" // first\n  // own line\n  title="t"\n) Go\n',
    );
  });

  test("text lines and text blocks", async () => {
    await formatsTo("|text\n|\n| two\n", "| text\n|\n| two\n");
    // A text block is content: its lines, extra indentation and `//` are kept.
    await formatsTo("p.\n  // not a comment { x }\n    indented\n", "p.\n  // not a comment {x}\n    indented\n");
    await formatsTo('p(class="x").\n  Hello\n', 'p(class="x").\n  Hello\n');
  });

  test("component calls keep default content and slots in order", async () => {
    const text = "Card(title={t})\n  p before\n  @slot footer\n    | Foot\n  p after\n";
    await formatsTo(text, text);
  });
});

describe("directives", () => {
  test("control flow heads are spaced canonically", async () => {
    await formatsTo(
      "@if   a&&b\n  p yes\n@else if c\n  p c\n@else\n  p no\n",
      "@if a && b\n  p yes\n@else if c\n  p c\n@else\n  p no\n",
    );
    await formatsTo(
      "@for {id,name} ,  i in items   key id\n  li {name}\n@empty\n  li none\n",
      "@for { id, name }, i in items key id\n  li {name}\n@empty\n  li none\n",
    );
    await formatsTo(
      "@await   posts\n  p {posts}\n@pending\n  p wait\n@catch   error\n  p {error}\n@await page.more   as   more\n  p {more}\n",
      "@await posts\n  p {posts}\n@pending\n  p wait\n@catch error\n  p {error}\n@await page.more as more\n  p {more}\n",
    );
    await formatsTo(
      "@match status\n  @default\n    | other\n  @case 'a'\n    | A\n",
      '@match status\n  @default\n    | other\n  @case "a"\n    | A\n',
    );
  });

  test("other directives", async () => {
    await formatsTo(
      '@doctype\n@let x =  {a:1}\n@html   raw\n@component Badge(label: string,  tone?: string)\n  span {label}\nBadge(label="x")\n',
      '@doctype\n@let x = { a: 1 }\n@html raw\n@component Badge(label: string,  tone?: string)\n  span {label}\nBadge(label="x")\n',
    );
  });

  test("multi-line code that Prettier would reshape is kept as written", async () => {
    const text =
      '@let columns = [\n  { key: "name", label: "Name" },\n  { key: "email", label: "Email" },\n] as const\n\np {columns.length}\n';
    await formatsTo(text, text);
  });
});

describe("sections", () => {
  test("imports, props and client state", async () => {
    await formatsTo(
      "@import {a,b} from 'x'\n@import type {User} from \"../db\"\n@props\n  name:string\n  count:number=1+1\n@client\n  state open=false\n\np {name}\n",
      '@import { a, b } from "x"\n@import type { User } from "../db"\n@props\n  name: string\n  count: number = 1 + 1\n@client\n  state open = false\n\np {name}\n',
    );
  });

  test("store lines keep their place among client states (decision 0009)", async () => {
    const formatted =
      '@import { cart } from "./cart"\n\n@client\n  state a = 1\n  store cart\n  state b = 2\n\np {cart.n}\n';
    await formatsTo(
      '@import {cart} from "./cart"\n\n@client\n  state a=1\n  store   cart\n  state b=2\n\np {cart.n}\n',
      formatted,
    );
    expect(await format(formatted)).toBe(formatted);
  });

  test("event lines keep their place among the props (decision 0671)", async () => {
    await formatsTo(
      "@props\n  open:boolean=false\n  on:openchange:   boolean\n  ...attrs\n\np\n",
      "@props\n  open: boolean = false\n  on:openchange: boolean\n  ...attrs\n\np\n",
    );
  });

  test("a dynamic tag keeps its braces (decision 0673)", async () => {
    await formatsTo('{as}.btn( class="x"   href={h} ) Go\n', '{as}.btn(class="x" href={h}) Go\n');
  });

  test("types are kept as written", async () => {
    const text = "@props\n  points: { month: string, cents: number }[]\n\np {points.length}\n";
    await formatsTo(text, text);
  });

  test("route schemas and loads", async () => {
    await formatsTo(
      [
        "@route",
        "  params:t.Object({id:t.Integer()})",
        "  query: t.Object({",
        "    tab: t.Optional(t.String()),",
        "  })",
        "  load user=findUser( params.id )??notFound()",
        "",
        "h1 {user.name}",
        "",
      ].join("\n"),
      [
        "@route",
        "  params: t.Object({ id: t.Integer() })",
        "  query: t.Object({",
        "    tab: t.Optional(t.String()),",
        "  })",
        "  load user = findUser(params.id) ?? notFound()",
        "",
        "h1 {user.name}",
        "",
      ].join("\n"),
    );
  });

  test("server declarations and action bodies", async () => {
    await formatsTo(
      [
        "@server",
        "  guard   requireUser( ctx )",
        '  state draft:t.String({maxLength:200})=""',
        "  load todos=list( draft )",
        "",
        "  action add(a:t.Integer(),b:t.String())",
        "    if (draft.trim()===\"\") return fail({draft:'Enter'})",
        "    const s = `x",
        "   y`",
        '    draft=""',
        "  action refresh()",
        "",
        "p {draft}",
        "",
      ].join("\n"),
      [
        "@server",
        "  guard requireUser(ctx)",
        '  state draft: t.String({ maxLength: 200 }) = ""',
        "  load todos = list(draft)",
        "",
        "  action add(a: t.Integer(), b: t.String())",
        '    if (draft.trim() === "") return fail({ draft: "Enter" })',
        // Template literal content keeps its exact whitespace.
        "    const s = `x",
        "   y`",
        '    draft = ""',
        "  action refresh()",
        "",
        "p {draft}",
        "",
      ].join("\n"),
    );
  });

  test("action parameters break like attribute lists", async () => {
    const text = "@server\n  action move(\n    id: t.Integer(),\n    to: t.String(),\n  )\n    go(id, to)\n\np x\n";
    await formatsTo(text, text);
    await formatsTo(
      "@server\n  action move(id: t.Integer(), to: t.String())\n    go(id, to)\n\np x\n",
      "@server\n  action move(\n    id: t.Integer(),\n    to: t.String(),\n  )\n    go(id, to)\n\np x\n",
      30,
    );
  });

  test("a stylesheet is kept as written", async () => {
    await formatsTo(
      "@style css\n  .a { color:red }\n    // not a comment\n\np x\n",
      "@style\n  .a { color:red }\n    // not a comment\n\np x\n",
    );
    await formatsTo("@style scss global\n  $x: 1;\n\np x\n", "@style scss global\n  $x: 1;\n\np x\n");
  });
});

describe("comments and blank lines", () => {
  test("comments are kept and indented to the line they introduce", async () => {
    await formatsTo(
      "// top\ndiv\n// child note\n  p\n      // deep\n  span\n// end\n",
      "// top\ndiv\n  // child note\n  p\n    // deep\n  span\n// end\n",
    );
  });

  test("comments in sections are kept", async () => {
    const text = "@server\n  // Why the guard.\n  guard ok(ctx)\n\n  // A state.\n  state n = 1\n\np {n}\n";
    await formatsTo(text, text);
  });

  test("runs of blank lines become one, with none at the start of a block or the file", async () => {
    await formatsTo("\n\ndiv\n\n  p a\n\n\n\n  p b\n\n\n", "div\n  p a\n\n  p b\n");
  });

  test("Windows line endings and trailing spaces", async () => {
    await formatsTo("div   \r\n  p a  \r\n", "div\n  p a\n");
  });

  test("an empty file stays empty", async () => {
    await formatsTo("", "");
    await formatsTo("// only a comment\n", "// only a comment\n");
  });
});

describe("refusal and options", () => {
  test("a file with errors is refused with its diagnostics", async () => {
    const promise = format("p(title=x)\n\tp\n", { filepath: "Bad.whip" });
    await expect(promise).rejects.toBeInstanceOf(WhippetSyntaxError);
    await expect(promise).rejects.toThrow(/Bad\.whip:1:3 WHIP2004/);
    await expect(promise).rejects.toThrow(/WHIP1001/);
  });

  test("with embedded language formatting off, code is kept as written", async () => {
    const text = "@let x =  {a:1}\np(  title={ a+b } ) { c }\n";
    expect(await format(text, { embeddedLanguageFormatting: "off" })).toBe("@let x = {a:1}\np(title={a+b}) {c}\n");
  });

  test("a line comment at the end of kept code keeps its line break", async () => {
    const text = "p(title={a // why\n  })\n";
    const once = await format(text);
    expect(once).toBe("p(\n  title={a // why\n  }\n)\n");
    expect(await format(once)).toBe(once);
  });
});

describe("transitions", () => {
  test("transition:, in:, out:, css, use and animate:flip print canonically", async () => {
    await formatsTo(
      "li(transition:fade in:fly={{y:16 , duration:200}} out:css='toast' transition:use={ swing } animate:flip={{ duration:150 }}) x\n",
      'li(transition:fade in:fly={{ y: 16, duration: 200 }} out:css="toast" transition:use={swing} animate:flip={{ duration: 150 }}) x\n',
      160,
    );
  });
});
