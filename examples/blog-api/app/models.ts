import { t } from "elysia";
import { defineModel } from "whippet-lang/data";

/** A blog post. `authorId` is the accounts user who wrote it; the blueprint sets it, never the client. */
export const posts = defineModel("posts", {
  columns: {
    id: t.Integer(),
    title: t.String({ minLength: 1, maxLength: 120 }),
    body: t.Optional(t.String({ maxLength: 10_000, default: "" })),
    status: t.Optional(t.UnionEnum(["published", "draft"])),
    authorId: t.String(),
    authorName: t.String(),
  },
  timestamps: true,
});
