import { definePolicy, type AccountUser } from "whippet-lang/accounts";

interface Post {
  readonly status: string;
  readonly authorId: string;
}

/**
 * Who may do what with posts. The blueprint checks `posts.<action>` on every request, and the live list's guard
 * checks `posts.list` on every refresh. Published posts are public to signed-in users; drafts only to their author.
 */
export const postsPolicy = definePolicy<Post>("posts", {
  list: () => true,
  show: (user: AccountUser, post: Post) => post.status === "published" || post.authorId === user.id,
  create: () => true,
  update: (user: AccountUser, post: Post) => post.authorId === user.id,
  delete: (user: AccountUser, post: Post) => post.authorId === user.id,
});
