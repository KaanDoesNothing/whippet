/**
 * Markdown that tries to put script on the page: raw HTML, unsafe URL schemes, attribute breakouts and the
 * placeholders the compiler uses internally.
 */
import { describe, expect, test } from "bun:test";
import { BLOCKED_URL } from "../../src/server/url";
import { compileMd, renderMd, where } from "./load";

const html = async (source: string, allowHtml = false): Promise<string> => (await renderMd(source, { allowHtml })).html;

describe("raw HTML is escaped by default", () => {
  test("inline tags", async () => {
    expect(await html("Hi <script>alert(1)</script> <img src=x onerror=alert(1)>")).toBe(
      "<p>Hi &lt;script&gt;alert(1)&lt;/script&gt; &lt;img src=x onerror=alert(1)&gt;</p>\n",
    );
  });

  test("HTML blocks become escaped paragraphs", async () => {
    expect(await html('<div onclick="x">\nhi\n</div>\n\n<script>\nalert(1)\n</script>\n')).toBe(
      "<p>&lt;div onclick=&quot;x&quot;&gt;\nhi\n&lt;/div&gt;</p>\n<p>&lt;script&gt;\nalert(1)\n&lt;/script&gt;</p>\n",
    );
  });

  test("comments are dropped, processing instructions escaped", async () => {
    expect(await html("a <!-- x --> <?php ?>")).toBe("<p>a  &lt;?php ?&gt;</p>\n");
  });

  test("a comment on its own line leaves nothing behind", async () => {
    expect(await html("<!-- prettier-ignore -->\nText\n\n<!-- note -->\n")).toBe("<p>Text</p>\n");
  });

  test("comments inside code stay visible as code", async () => {
    expect(await html("`<!-- a -->`\n\n```\n<!-- b -->\n```\n")).toBe(
      "<p><code>&lt;!-- a --&gt;</code></p>\n<pre><code>&lt;!-- b --&gt;\n</code></pre>\n",
    );
  });

  test("inside headings, the table of contents text is plain", async () => {
    const { html: out, result } = await renderMd("## <img src=x onerror=alert(1)>Title\n");
    expect(out).toBe('<h2 id="img-srcx-onerroralert1title">&lt;img src=x onerror=alert(1)&gt;Title</h2>\n');
    expect(result.headings[0]?.text).toBe("<img src=x onerror=alert(1)>Title");
  });
});

describe("unsafe URLs are blocked with a WHIP6007 warning", () => {
  const cases = [
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "java&#115;cript:alert(1)",
    "javascript&colon;alert(1)",
    "vbscript:msgbox(1)",
    "data:text/html;base64,PHNjcmlwdD4=",
    "data:image/svg+xml;base64,PHN2Zz4=",
  ];
  for (const url of cases) {
    test(`link ${url}`, async () => {
      const { html: out, result } = await renderMd(`[x](<${url}>)`);
      expect(out).toBe(`<p><a href="${BLOCKED_URL}">x</a></p>\n`);
      expect(result.diagnostics.map((d) => [d.code, d.severity])).toEqual([["WHIP6007", "warning"]]);
    });
  }

  test("images", async () => {
    const { html: out } = await renderMd("![x](javascript:alert(1))");
    expect(out).toBe(`<p><img src="${BLOCKED_URL}" alt="x"></p>\n`);
  });

  test("autolinks", async () => {
    expect(await html("<javascript:alert(1)>")).toBe(`<p><a href="${BLOCKED_URL}">javascript:alert(1)</a></p>\n`);
  });

  test("reference definitions", async () => {
    expect(await html("[x]\n\n[x]: javascript:alert(1)\n")).toBe(`<p><a href="${BLOCKED_URL}">x</a></p>\n`);
  });

  test("the warning points at the URL, after the frontmatter", () => {
    const result = compileMd("---\ntitle: T\n---\nSee [x](javascript:void(0)).\n");
    expect(where(result)).toEqual(["WHIP6007 4:9"]);
  });

  test("a backslash before the colon leaves no scheme, so the URL is relative", async () => {
    // Browsers do not accept `\` in a scheme, so this is a relative path, not a javascript: URL.
    const { html: out, result } = await renderMd("[x](javascript\\:alert(1))\n");
    expect(out).toBe('<p><a href="javascript\\:alert(1)">x</a></p>\n');
    expect(result.diagnostics).toEqual([]);
  });

  test("safe schemes, relative URLs and raster data images pass", async () => {
    const out = await html(
      "[a](https://x) [b](mailto:a@b.c) [c](tel:1) [d](../x?y#z) ![e](data:image/png;base64,AAAA)",
    );
    expect(out).not.toContain(BLOCKED_URL);
  });
});

describe("attribute breakouts", () => {
  test("quotes in URLs and titles are escaped", async () => {
    // Bun.markdown keeps backslashes in titles; either way the quotes are escaped.
    expect(await html('[x](</a" onmouseover="alert(1)> "t\\" onclick=\\"y")')).toBe(
      '<p><a href="/a&quot; onmouseover=&quot;alert(1)" title="t\\&quot; onclick=\\&quot;y">x</a></p>\n',
    );
  });

  test("alt text is plain and escaped", async () => {
    expect(await html('![a" onerror="x **b**](/i.png)')).toBe(
      '<p><img src="/i.png" alt="a&quot; onerror=&quot;x b"></p>\n',
    );
  });

  test("a fence language cannot break out of the class attribute", async () => {
    expect(await html('```x"><script>\ncode\n```\n')).toBe(
      '<pre><code class="language-x&quot;&gt;&lt;script&gt;">code\n</code></pre>\n',
    );
  });
});

describe("allowHtml", () => {
  test("passes inline and block HTML through", async () => {
    expect(
      await html(
        'A <kbd title="&amp;">Ctrl</kbd> key.\n\n<details>\n<summary>More</summary>\n\nBody *md*\n\n</details>\n',
        true,
      ),
    ).toBe(
      '<p>A <kbd title="&amp;">Ctrl</kbd> key.</p>\n<details>\n<summary>More</summary>\n<p>Body <em>md</em></p>\n</details>\n',
    );
  });

  test("still escapes text that only decodes to HTML", async () => {
    expect(await html("&lt;script&gt;alert(1)&lt;/script&gt;", true)).toBe(
      "<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>\n",
    );
  });

  test("still escapes code, and tags inside code spans stay text", async () => {
    expect(await html("`<b>` and\n\n```\n<div>\n```\n", true)).toBe(
      "<p><code>&lt;b&gt;</code> and</p>\n<pre><code>&lt;div&gt;\n</code></pre>\n",
    );
  });

  test("still blocks unsafe Markdown link URLs", async () => {
    expect(await html("[x](javascript:alert(1))", true)).toContain(BLOCKED_URL);
  });

  test("NUL characters cannot forge the raw HTML marker", async () => {
    const out = await html("a \u0000<b>\u0000 c", true);
    expect(out).not.toContain("\u0000");
    expect(out).toContain("<b>");
  });
});

describe("internal placeholders", () => {
  test("text that looks like a placeholder is ordinary text", async () => {
    const source = "---\nimports:\n  Box: ./Box.whip\n---\nWHIPMD0X0X and WHIPMD1X\n\n::Box\n";
    const { html: out } = await renderMd(source, {}, { "Box.whip": "b box\n" });
    expect(out).toBe("<p>WHIPMD0X0X and WHIPMD1X</p>\n<b>box</b>");
  });
});
