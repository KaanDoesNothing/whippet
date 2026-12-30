import { t, type Static } from "elysia";

/** The frontmatter of a blog post, checked for every file in app/content/blog. */
export const post = t.Object({
  title: t.String(),
  date: t.Date(), // YAML dates become Date objects
  draft: t.Optional(t.Boolean()),
});

// Types content("blog") everywhere, without repeating the schema.
declare module "whippet-lang/content" {
  interface ContentCollections {
    blog: Static<typeof post>;
  }
}
