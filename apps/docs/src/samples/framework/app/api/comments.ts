// app/api/comments.ts
import type { ApiContext } from "whippet-lang/app";
import { notify } from "whippet-lang/notifications";
import commentPosted from "../notifications/comment-posted";

export async function POST({ redirect }: ApiContext) {
  const author = { id: 7, email: "grace@example.com", name: "Grace" };
  await notify(author, commentPosted, { post: "Hello", link: "https://example.com/posts/hello#comments" });
  return redirect("/posts/hello");
}
