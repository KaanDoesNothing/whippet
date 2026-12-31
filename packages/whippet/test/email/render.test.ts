/**
 * Rendering emails (decision 0541): the HTML tree, the style inliner, the plain-text version and `renderEmail`.
 */
import { describe, expect, test } from "bun:test";
import { component } from "../../src/server/component";
import { parseHtml, writeHtml, elements, attribute } from "../../src/email/html";
import { inlineRules, parseDeclarations, parseSelector, splitCss } from "../../src/email/inline";
import { htmlToText } from "../../src/email/text";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderEmail } from "../../src/email/index";
import { setAppI18n } from "../../src/i18n/app";
import { locale, t } from "../../src/i18n/index";
import { createI18n } from "../../src/i18n/request";
import Welcome from "./fixtures/Welcome.whip";
import Document from "./fixtures/Document.whip";

const inline = (html: string, css: string): { html: string; rest: string } => {
  const tree = parseHtml(html);
  const { rules, rest } = splitCss(css);
  inlineRules(tree, rules);
  return { html: writeHtml(tree), rest };
};

describe("the HTML tree", () => {
  test("parses and writes back what Whippet renders", () => {
    const source =
      '<!doctype html><html lang="en"><head><title>A &amp; B</title><style>p > a { color: red }</style></head>' +
      '<body><!-- note --><p class=x id=\'y\' hidden>Hi<br>there <img src="a.png" alt="A"></p></body></html>';
    const tree = parseHtml(source);
    expect(writeHtml(tree)).toBe(
      '<!doctype html><html lang="en"><head><title>A &amp; B</title><style>p > a { color: red }</style></head>' +
        '<body><!-- note --><p class="x" id="y" hidden>Hi<br>there <img src="a.png" alt="A"></p></body></html>',
    );
    expect([...elements(tree)].map(({ element }) => element.tag)).toEqual([
      "html",
      "head",
      "title",
      "style",
      "body",
      "p",
      "br",
      "img",
    ]);
  });

  test("never throws on broken markup", () => {
    expect(writeHtml(parseHtml("a < b <p>x</div></p>tail"))).toBe("a < b <p>x</p>tail");
    expect(writeHtml(parseHtml("<p><b>x</p>y"))).toBe("<p><b>x</b></p>y");
    expect(writeHtml(parseHtml("<!-- open"))).toBe("<!-- open-->");
    expect(writeHtml(parseHtml("<!doctype html"))).toBe("<!doctype html>");
    expect(writeHtml(parseHtml("<script>if (a < b) x()"))).toBe("<script>if (a < b) x()</script>");
    expect(writeHtml(parseHtml('<p a="1" =b c>'))).toBe('<p a="1" b c></p>');
    expect(writeHtml(parseHtml("<p q='say \"hi\"'></p>"))).toBe('<p q="say &quot;hi&quot;"></p>');
    expect(attribute(parseHtml("<p>")[0] as never, "x")).toBeUndefined();
  });
});

describe("the inliner", () => {
  test("matches type, class, id, attribute, child and descendant selectors in cascade order", () => {
    const { html } = inline(
      '<div class="card big" id="main"><p data-k="a b" style="color: blue">x</p><section><p>y</p></section></div>',
      "p { color: red; margin: 0 } .card > p { color: green } #main p { padding: 1px } " +
        "[data-k~=b] { border: 0 } [data-k='a b'] { font-weight: bold } div.card.big { width: 1px } " +
        "* { box-sizing: border-box } .card p { line-height: 2 !important }",
    );
    expect(html).toContain(
      '<p data-k="a b" style="box-sizing: border-box; margin: 0; border: 0; font-weight: bold; padding: 1px; color: blue; line-height: 2">',
    );
    expect(html).toContain('<section style="box-sizing: border-box">');
    expect(html).toContain(
      '<p style="box-sizing: border-box; color: red; margin: 0; padding: 1px; line-height: 2">y</p>',
    );
    expect(html).toContain('style="box-sizing: border-box; width: 1px"');
  });

  test("keeps what it cannot inline, and resolves custom properties", () => {
    const { html, rest } = inline(
      '<html><body><p class="a" style="--x: 3px; margin: var(--x)">x</p><a class="b">l</a></body></html>',
      '/* c */ @import url(x.css); @charset "utf-8"; :root { --ink: #111; --pad: var(--ink) } ' +
        "p { color: var(--ink); padding: var(--none, 2px) } a:hover, a.b { color: red } " +
        "@media (max-width: 600px) { p { font-size: 18px } } @font-face { font-family: X; src: url(x.woff2) } " +
        "p + a { x: y } p { : bad; ok-prop: 1 !important } p{",
    );
    expect(html).toContain('style="color: #111; padding: 2px; margin: 3px; ok-prop: 1"');
    expect(html).toContain('<a class="b" style="color: red">');
    expect(rest).toContain("@import url(x.css);");
    expect(rest).toContain("a:hover {");
    expect(rest).toContain("@media (max-width: 600px)");
    expect(rest).toContain("@font-face");
    expect(rest).toContain("p + a {");
    expect(rest).not.toContain("/* c */");
  });

  test("parses selectors and declarations", () => {
    expect(parseSelector(".card > p")?.specificity).toBe(11);
    expect(parseSelector("#a .b c")?.specificity).toBe(111);
    expect(parseSelector("a:hover")).toBeNull();
    expect(parseSelector("> p")).toBeNull();
    expect(parseSelector("p >")).toBeNull();
    expect(parseSelector("p > > a")).toBeNull();
    expect(parseSelector("")).toBeNull();
    expect(parseDeclarations("color: red; --Brand: x; font: 12px/1 'a;b'")).toEqual([
      { property: "color", value: "red", important: false },
      { property: "--Brand", value: "x", important: false },
      { property: "font", value: "12px/1 'a;b'", important: false },
    ]);
  });

  test("removes a style attribute left empty and stops on deep var() chains", () => {
    expect(inline('<p style="--a: 1">x</p>', "").html).toBe("<p>x</p>");
    const { html } = inline("<p>x</p>", "p { --a: var(--a); color: var(--a) }");
    expect(html).toContain("<p style=");
  });
});

describe("the plain-text version", () => {
  const text = (html: string): string => htmlToText(parseHtml(html));

  test("reads blocks, lists, links, images and tables", () => {
    expect(
      text(
        "<h1>Hi</h1><p>One<br>two</p><ul><li>a</li><li>b</li></ul>" +
          '<p><a href="https://x.test">https://x.test</a> <a href="mailto:a@x.test">write</a> ' +
          '<a href="#top">top</a> <a href="javascript:x()">js</a> <a href="https://y.test"></a></p>' +
          '<img alt="Logo"><img alt=""><hr><table><tr><td>A</td><td>B</td></tr><tr><th>C</th></tr></table>' +
          '<pre>  keep\n  lines</pre><div hidden>no</div><div aria-hidden="true">no</div>' +
          '<div style="display: none">no</div><style>p{}</style><p>a&nbsp;b &amp; c</p>',
      ),
    ).toBe(
      "Hi\n\nOne\ntwo\n\n- a\n- b\n\nhttps://x.test write (a@x.test) top js https://y.test\n\nLogo\n\n" +
        "------------------------\n\nA B\nC\n\nkeep\nlines\n\na b & c",
    );
  });

  test("wraps long lines but never splits a word", () => {
    const long = `${"word ".repeat(30)}https://example.com/${"x".repeat(90)}`;
    const lines = text(`<p>${long}</p>`).split("\n");
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((line) => line.length <= 78 || !line.includes(" "))).toBe(true);
  });
});

describe("renderEmail", () => {
  test("inlines @style CSS, adds the head, preheader and wrapper, and makes the text version", async () => {
    const email = await renderEmail(Welcome, { name: "Ada <3", link: "https://x.test/c?a=1&b=2" });
    expect(email.subject).toBe("Welcome, Ada <3");
    expect(email.html.startsWith('<!doctype html><html lang="en"><head><meta charset="utf-8">')).toBe(true);
    expect(email.html).toContain('<meta name="color-scheme" content="light dark">');
    expect(email.html).toContain("<title>Welcome, Ada &lt;3</title>");
    expect(email.html).toContain("@media (prefers-color-scheme: dark)");
    expect(email.html).toContain('class="card" style="background: #ffffff; padding: 24px; color: #111111"');
    expect(email.html).toContain('<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">');
    expect(email.html).toContain("Confirm your address to get started.&#847;");
    // Scope attributes stay only where the remaining CSS needs them.
    expect(email.html).toMatch(/<a data-w-\w+ class="button"/);
    expect(email.text).toBe(
      "Welcome, Ada <3!\n\nThanks for signing up. Confirm your address:\n\n" +
        "Confirm my address (https://x.test/c?a=1&b=2)\n\n- One\n- Two",
    );
  });

  test("options win, and a full document keeps its own layout", async () => {
    const email = await renderEmail(
      Document,
      { title: "Report" },
      { subject: "Custom", preheader: "Read <me>", lang: "de" },
    );
    expect(email.subject).toBe("Custom");
    expect(email.html).toContain('<html lang="en">');
    expect(email.html).toContain("Read &lt;me&gt;");
    expect(email.html).toContain('<td style="color: #0f766e">Report</td>');
    expect(email.html).toContain('<table role="note" cellpadding="0" cellspacing="0" border="0">');
    expect(email.html).toContain('<img src="logo.png" alt="" border="0">');
    expect(email.text).toBe("Report");
    // No CSS is left that needs the scope attributes, so they are gone.
    expect(email.html).not.toContain("data-w-");
  });

  test("a fragment without head or body gets them, and a context reaches the component", async () => {
    const bare = component<Record<string, never>>({
      name: "Bare",
      id: "test/Bare",
      render: (_, ctx) =>
        Promise.resolve(`<html><p>${String(Reflect.get(ctx.context as object, "who"))}</p><img src="x.png"></html>`),
    });
    const email = await renderEmail(bare, {}, { context: { who: "Ada" }, width: 480 });
    expect(email.subject).toBeUndefined();
    expect(email.html).toContain("<head><meta charset");
    expect(email.html).toContain('<body><p>Ada</p><img src="x.png" border="0" alt=""></body>');
    const empty = component<Record<string, never>>({
      name: "E",
      id: "test/E",
      render: () => Promise.resolve("<p>x</p>"),
    });
    expect((await renderEmail(empty, {}, { width: 480 })).html).toContain("max-width: 480px");
  });

  test("refuses live components and subjects with line breaks", async () => {
    // A component with a live definition; renderEmail refuses it before looking at the definition.
    const live = { ...Welcome, live: {} } as unknown as typeof Welcome;
    await expect(renderEmail(live, {})).rejects.toThrow("is a live component");
    await expect(renderEmail(Welcome, { name: "x", link: "y" }, { subject: "a\r\nBcc: x@y.test" })).rejects.toThrow(
      "the subject contains a line break",
    );
  });
});

describe("renderEmail in a locale (decision 0595)", () => {
  const Greeting = component<{ name: string }>({
    name: "Greeting",
    id: "emails/Greeting",
    // A task has no request: `t()` and `locale()` read the locale renderEmail sets.
    render: ($props) => Promise.resolve(`<title>${t("subject")}</title><p>${locale()}: ${t("hi", $props)}</p>`),
  });

  test("renders with the app's catalogs outside a request, and sets lang", async () => {
    const root = mkdtempSync(join(tmpdir(), "whippet-email-i18n-"));
    try {
      mkdirSync(join(root, "app", "locales"), { recursive: true });
      writeFileSync(join(root, "app/locales/en.json"), JSON.stringify({ subject: "Hello", hi: "Hi {name}" }));
      writeFileSync(join(root, "app/locales/de.json"), JSON.stringify({ subject: "Hallo", hi: "Hallo {name}" }));
      setAppI18n(createI18n({ locales: ["en", "de"], defaultLocale: "en" }, root));
      const german = await renderEmail(Greeting, { name: "Ada" }, { locale: "de" });
      expect(german.subject).toBe("Hallo");
      expect(german.text).toContain("de: Hallo Ada");
      expect(german.html).toContain('<html lang="de">');
      const english = await renderEmail(Greeting, { name: "Ada" }, { locale: "en", lang: "en-GB" });
      expect(english.text).toContain("en: Hi Ada");
      expect(english.html).toContain('<html lang="en-GB">');
      await expect(renderEmail(Greeting, { name: "Ada" }, { locale: "fr" })).rejects.toThrow(
        'renderEmail() got locale "fr", which is not one of the i18n locales (en, de)',
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
