/**
 * `GET /api/avatars/:key`: a stored avatar, with headers that keep the browser from running or sniffing it
 * (decision 0455). Avatars are public on this site; a private file would check `ctx` first.
 */
import { t } from "elysia";
import { defineRoute } from "whippet-lang/app";
import { serveUpload } from "whippet-lang/forms";
import { uploads } from "../../storage";

export const GET = defineRoute({
  params: t.Object({ key: t.String({ maxLength: 64 }) }),
  handler: ({ params }) =>
    serveUpload(`avatars/${params.key}`, { storage: uploads, cache: "public, max-age=31536000, immutable" }),
});
