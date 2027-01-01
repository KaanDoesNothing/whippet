/**
 * `GET /api/files/:id`: the file attached to comment `id`, for members of the issue's team only. `serveUpload`
 * answers with headers that keep the browser from running or sniffing it; anything but an image downloads.
 */
import { t } from "elysia";
import { can } from "whippet-lang/accounts";
import { defineRoute } from "whippet-lang/app";
import { serveUpload } from "whippet-lang/forms";
import { commentById, issueById } from "../../issues";
import { uploads } from "../../uploads";

export const GET = defineRoute({
  params: t.Object({ id: t.Integer({ minimum: 1 }) }),
  handler: async ({ ctx, params, notFound }) => {
    const comment = await commentById(params.id);
    const issue = comment === null ? null : await issueById(comment.issueId);
    // A file the visitor may not see is answered like one that does not exist.
    if (comment?.fileKey == null || issue === null || !can(ctx, "issues.show", issue)) return notFound();
    return serveUpload(comment.fileKey, { storage: uploads, cache: "private, max-age=3600" });
  },
});
