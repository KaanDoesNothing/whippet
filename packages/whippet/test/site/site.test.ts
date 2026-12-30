/**
 * A content site served in development: `.md` pages, the layouts' `page` prop, `@markdown` blocks and
 * `content()` collections from the config (decisions 0160 to 0163).
 */
import { afterAll, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { loadConfig } from "../../src/config";
import { removeProject } from "../cli/helpers";
import { siteProject } from "./project";

const root = siteProject({}, true);
afterAll(() => {
  removeProject(root);
});
const app = await createApp(await loadConfig(root), { root, dev: true });

async function get(path: string): Promise<{ status: number; body: string }> {
  const response = await app.handle(new Request(`http://localhost${path}`));
  return { status: response.status, body: await response.text() };
}

describe("a content site", () => {
  test("a .md page is a route, and its layout gets the frontmatter title and headings", async () => {
    const { status, body } = await get("/about");
    expect(status).toBe(200);
    expect(body).toContain('<main data-path="/about" data-toc="ignored-heading"><h1 class="title">About us</h1>');
    expect(body).toContain("<p>Some <em>text</em>.");
  });

  test("a .md page without a title uses its first heading", async () => {
    expect((await get("/secret")).body).toContain('<h1 class="title">Secret</h1>');
  });

  test("a .whip page's `title` load reaches the layout, and @markdown escapes values", async () => {
    const { body } = await get("/");
    expect(body).toContain('<h1 class="title">Home</h1>');
    expect(body).toContain('<h2 id="hi">Hi &lt;World&gt;</h2>');
    expect(body).toContain('<a href="/about">about us</a>');
  });

  test("content() reads the configured collection, sorted and validated", async () => {
    const { body } = await get("/blog");
    expect(body.indexOf("Second post")).toBeLessThan(body.indexOf("First post"));
    expect(body).toContain('<a href="/blog/first">First post</a>');
  });

  test("an entry renders through load(), with its title in the layout", async () => {
    const { status, body } = await get("/blog/first");
    expect(status).toBe(200);
    expect(body).toContain('<h1 class="title">First post</h1>');
    expect(body).toContain("<article><p>Hello from the first post.</p>\n</article>");
    expect((await get("/blog/nope")).status).toBe(404);
  });
});
