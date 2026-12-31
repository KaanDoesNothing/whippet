// app/api/posts/[id].ts
import type { ApiContext } from "whippet-lang/app";
import { authorize, requireUser } from "whippet-lang/accounts";
import type { Post } from "../../policies";

declare function findPost(id: number): Post | null;
declare function savePost(post: Post, body: unknown): Post;

export function PATCH({ ctx, params, body, notFound }: ApiContext<{ id: string }>) {
  // A session, or `Authorization: Bearer whp_…` with the posts:write scope; else 401.
  requireUser(ctx, { scope: "posts:write" });
  const post = findPost(Number(params.id)) ?? notFound();
  // Not the author: 403.
  authorize(ctx, "update", post);
  return savePost(post, body);
}
