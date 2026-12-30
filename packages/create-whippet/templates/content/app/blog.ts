import { t, type Static } from "elysia";

/** The frontmatter every post in app/content/blog must have. A post that does not match stops the build. */
export const post = t.Object({
  title: t.String(),
  date: t.Date(), // YAML dates become Date objects
  description: t.String(),
  draft: t.Optional(t.Boolean()),
});

// Types content("blog") in every page, without repeating the schema.
declare module "whippet-lang/content" {
  interface ContentCollections {
    blog: Static<typeof post>;
  }
}
