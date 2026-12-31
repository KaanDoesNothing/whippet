// app/policies.ts: imported once, from whippet.config.ts or app/server.ts, so the rules exist before requests.
import { defineGate, definePolicy, type AccountUser } from "whippet-lang/accounts";

export interface Post {
  readonly id: number;
  readonly authorId: string;
  readonly published: boolean;
}

const isPost = (value: unknown): value is Post => typeof value === "object" && value !== null && "authorId" in value;

// One ability: `can("publish-posts")`.
export const publishPosts = defineGate("publish-posts", (user) => user.data.role === "editor");

// The actions on posts: `can("update", post)` or `can("posts.update", post)`.
export const posts = definePolicy<Post>("posts", {
  matches: isPost,
  // Admins may do everything; `undefined` goes on to the rule.
  before: (user) => (user.data.role === "admin" ? true : undefined),
  view: (user: AccountUser, post: Post) => post.published || post.authorId === user.id,
  update: (user: AccountUser, post: Post) => post.authorId === user.id,
  delete: (user: AccountUser, post: Post) => post.authorId === user.id,
});
