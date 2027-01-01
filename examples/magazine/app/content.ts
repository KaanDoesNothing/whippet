/**
 * The frontmatter of the two collections, checked for every file when a collection is first read. Each article
 * and author exists once per language, in `app/content/<collection>/<locale>/<slug>.md`; the file name is the same
 * in every language, so a page's address is the same too and the language switcher can move between them.
 */
import { t, type Static } from "elysia";

/** Every tag. A tag outside this list is a frontmatter error, and each has a name in both catalogs. */
export const TAGS = [
  "nature",
  "walking",
  "travel",
  "coast",
  "food",
  "gardens",
  "craft",
  "history",
  "city",
  "science",
] as const;
export type Tag = (typeof TAGS)[number];

export const article = t.Object({
  title: t.String({ minLength: 1, maxLength: 90 }),
  description: t.String({ minLength: 1, maxLength: 200 }),
  date: t.Date(),
  /** The author's file name in app/content/authors/<locale>/. */
  author: t.String(),
  /** Tag keys; their names are in the catalogs under `tags.*`. */
  tags: t.Array(t.UnionEnum(TAGS), { minItems: 1 }),
  /** A photo's name in app/photos.ts. */
  image: t.String(),
  imageAlt: t.String({ minLength: 1 }),
  draft: t.Optional(t.Boolean()),
});

/** A page of fixed text, such as About, in one language. */
export const page = t.Object({
  title: t.String({ minLength: 1 }),
  description: t.String({ minLength: 1 }),
});

export const author = t.Object({
  name: t.String({ minLength: 1 }),
  role: t.String({ minLength: 1 }),
});

declare module "whippet-lang/content" {
  interface ContentCollections {
    articles: Static<typeof article>;
    authors: Static<typeof author>;
    pages: Static<typeof page>;
  }
}
