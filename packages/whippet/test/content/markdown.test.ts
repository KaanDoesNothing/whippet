import { describe, expect, test } from "bun:test";
import { renderMarkdown } from "../../src/content";

// Markdown written by visitors (decision 0871): the same renderer as .md files, never with raw HTML.
describe("renderMarkdown", () => {
  test("renders GitHub-flavoured Markdown", () => {
    const html = renderMarkdown("**bold** ~~old~~\n\n- [x] done\n\n| a |\n|---|\n| 1 |");
    expect(html).toContain("<strong>bold</strong> <del>old</del>");
    expect(html).toContain('<input type="checkbox" disabled checked> done');
    expect(html).toContain("<td>1</td>");
  });

  test("shows raw HTML as text, inline and as a block", () => {
    const html = renderMarkdown(
      'hi <img src=x onerror="alert(1)">\n\n<script>alert(1)</script>\n\n<div onclick=x>a</div>',
    );
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<div");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  test("replaces unsafe URLs in links and images", () => {
    const html = renderMarkdown("[x](javascript:alert(1)) ![y](data:text/html,hi) [z](JaVaScRiPt&colon;alert(1))");
    expect(html).not.toMatch(/javascript|data:text/i);
    expect(html.match(/about:invalid/g)).toHaveLength(3);
  });

  test("prefixes heading ids and marks links as user content", () => {
    const html = renderMarkdown("# Body\n\n## Body\n\n[site](https://example.com) www.example.com");
    expect(html).toContain('<h1 id="user-content-body">');
    expect(html).toContain('<h2 id="user-content-body-1">');
    expect(html).toContain('<a rel="nofollow ugc noopener" href="https://example.com">site</a>');
    expect(html).toContain('href="http://www.example.com"');
  });

  test("takes its own prefix and rel", () => {
    const html = renderMarkdown("# A\n\n[b](/b)", { idPrefix: "c7-", rel: "" });
    expect(html).toContain('<h1 id="c7-a">');
    expect(html).toContain('<a href="/b">b</a>');
    expect(renderMarkdown("[b](/b)", { rel: 'x" onclick="y' })).toContain('<a rel="x onclicky" href="/b">');
  });

  test("keeps code as text and directives as plain text", () => {
    const html = renderMarkdown('`<a href="x">`\n\n```html\n<b>hi</b>\n```\n\n::Callout(title="x")');
    expect(html).toContain("<code>&lt;a href=&quot;x&quot;&gt;</code>");
    expect(html).toContain('<pre><code class="language-html">&lt;b&gt;hi&lt;/b&gt;');
    expect(html).toContain("<p>::Callout(title=&quot;x&quot;)</p>");
  });

  test("reads Windows line endings and drops comments", () => {
    expect(renderMarkdown("a\r\n\r\n<!-- note -->\r\n\r\nb")).toBe("<p>a</p>\n<p>b</p>\n");
    expect(renderMarkdown("")).toBe("");
  });
});
