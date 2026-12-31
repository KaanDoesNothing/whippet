/**
 * `POST /api/avatar`: a new avatar without JavaScript (decision 0454), as `multipart/form-data`. The file's type is
 * read from its bytes; a page renamed to `.png` is refused.
 */
import type { ApiContext } from "whippet-lang/app";
import { requireSession } from "whippet-lang/auth";
import { avatar } from "../forms";
import { setAvatar } from "../avatars";
import { uploads } from "../storage";

export async function POST({ body, session, redirect }: ApiContext) {
  const { userId } = requireSession({ session });
  const result = await avatar.parse(body);
  if (!result.ok) return avatar.retry(result, "/users/me");
  const old = setAvatar(userId, await result.data.avatar.save({ prefix: "avatars" }));
  if (old !== null) await uploads.delete(old);
  return redirect("/users/me");
}
