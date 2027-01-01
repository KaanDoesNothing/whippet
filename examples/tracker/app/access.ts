/**
 * Loads a record and checks a rule in one call. Actions use them because a snapshot can be replayed until it
 * expires, so every action checks current data, never what the page showed. Pages check in `@route` with
 * `authorize`, which answers the record it checked.
 */
import type { ResolvedContext } from "whippet-lang";
import { authorize, Forbidden } from "whippet-lang/accounts";
import { commentById, issueById } from "./issues";
import type { Comment, Issue } from "./models";

/** The issue, when the user may change it; else `Forbidden` (403). */
export async function writable(ctx: ResolvedContext, issueId: number): Promise<Issue> {
  return authorize(ctx, "issues.update", (await issueById(issueId)) ?? forbidden());
}

/** The issue, when the user may comment on it; else `Forbidden` (403). */
export async function commentable(ctx: ResolvedContext, issueId: number): Promise<Issue> {
  return authorize(ctx, "issues.comment", (await issueById(issueId)) ?? forbidden());
}

/** The comment and its issue, when the user may delete the comment; else `Forbidden` (403). */
export async function deletable(ctx: ResolvedContext, commentId: number): Promise<{ comment: Comment; issue: Issue }> {
  const comment = await commentById(commentId);
  const issue = comment === null ? null : await issueById(comment.issueId);
  if (comment === null || issue === null) return forbidden();
  authorize(ctx, "comments.delete", { ...comment, projectId: issue.projectId });
  return { comment, issue };
}

function forbidden(): never {
  throw new Forbidden();
}
