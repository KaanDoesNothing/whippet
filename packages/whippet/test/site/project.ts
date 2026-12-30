/**
 * A small content site written into a temp folder: Markdown pages, a `@markdown` block, a layout that reads
 * `page`, and a blog collection read through `content()`. Imports use absolute paths, because a temp folder
 * cannot resolve `whippet-lang` or `elysia` by name.
 */
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tempProject, writeFiles } from "../cli/helpers";

const src = (path: string): string =>
  fileURLToPath(new URL(`../../src/${path}`, import.meta.url)).replaceAll("\\", "/");
const ELYSIA = Bun.resolveSync("elysia", import.meta.dir).replaceAll("\\", "/");

/** The site's files by project path. */
export const SITE: Readonly<Record<string, string>> = {
  "whippet.config.ts": `import { t } from ${JSON.stringify(ELYSIA)};
import { content } from ${JSON.stringify(src("content/index.ts"))};

export default {
  secret: "x".repeat(32),
  markdown: { highlight: (code: string, lang: string) => \`<pre class="hl-\${lang}">\${code.length}</pre>\` },
  content: {
    collections: { blog: { schema: t.Object({ title: t.String(), date: t.Date(), draft: t.Optional(t.Boolean()) }) } },
  },
  prerender: {
    routes: async () => (await content("blog")).map((post) => "/blog/" + post.slug),
    exclude: ["/secret"],
  },
};
`,
  "app/pages/_layout.whip": `@import type { PageInfo } from ${JSON.stringify(src("index.ts"))}
@props
  page: PageInfo

main(data-path={page.path} data-toc={page.headings.map((h) => h.id).join(" ")})
  h1.title {page.title ?? "Untitled"}
  @children
`,
  "app/pages/index.whip": `@route
  load title = "Home"
  load name = "<World>"

@markdown
  ## Hi {name}

  Read [about us](/about) and the [blog](/blog/).

  \`\`\`ts
  const x = 1;
  \`\`\`
`,
  "app/pages/about.md": `---
title: About us
---
# Ignored heading

Some *text*. A [missing page](/nowhere).
`,
  "app/pages/secret.md": "# Secret\n",
  "app/pages/blog/index.whip": `@import { content } from ${JSON.stringify(src("content/index.ts"))}
@route
  load posts = content("blog")

ul
  @for post in posts key post.slug
    li
      a(href="/blog/{post.slug}") {post.data.title}
`,
  "app/pages/blog/[slug].whip": `@import { content } from ${JSON.stringify(src("content/index.ts"))}
@route
  params: t.Object({ slug: t.String() })
  load post = (await content("blog")).find((entry) => entry.slug === params.slug) ?? notFound()
  load title = post.data.title
  load Body = await post.load()

article
  Body
`,
  "app/content/blog/first.md": "---\ntitle: First post\ndate: 2026-01-01\n---\nHello from the first post.\n",
  "app/content/blog/second.md": "---\ntitle: Second post\ndate: 2026-02-01\n---\nThe second post.\n",
  "README.md": "::NotAComponent\n",
};

/**
 * Writes the site into a new folder and returns it: in the OS temp folder, or inside this test folder when
 * `inside` is set, for tests in this process, whose `.whip` loader only compiles files under the repository.
 *
 * @example
 * ```ts
 * const root = siteProject();
 * ```
 */
export function siteProject(extra: Readonly<Record<string, string>> = {}, inside = false): string {
  if (!inside) return tempProject({ ...SITE, ...extra });
  const root = mkdtempSync(join(import.meta.dir, ".site-"));
  writeFiles(root, { ...SITE, ...extra });
  return root;
}
