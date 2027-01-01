/**
 * Loads a record and checks a rule in one call. Actions use them because a snapshot can be replayed until it
 * expires, so every action checks current data, never what the page showed. Pages use `allowed` in `@route`, where
 * a check has to be a load (docs/decisions/0870-dogfooding-findings.md).
 */
import type { ResolvedContext } from "whippet-lang";
import { authorize, Forbidden } from "whippet-lang/accounts";
import { commentById, issueById } from "./issues";
import type { Comment, Issue } from "./models";

/**
 * `record` when the user may do `ability` to it; else `Forbidden` (403).
 *
 * @example
 * ```whip
 * load project = allowed(ctx, "projects.view", (await projectByKey(params.key)) ?? notFound())
 * ```
 */
export function allowed<T>(ctx: ResolvedContext, ability: string, record: T): T {
  authorize(ctx, ability, record);
  return record;
}

/** The issue, when the user may change it; else `Forbidden` (403). */
export async function writable(ctx: ResolvedContext, issueId: number): Promise<Issue> {
  const issue = await issueById(issueId);
  if (issue === null) throw new Forbidden();
  return allowed(ctx, "issues.update", issue);
}

/** The issue, when the user may comment on it; else `Forbidden` (403). */
export async function commentable(ctx: ResolvedContext, issueId: number): Promise<Issue> {
  const issue = await issueById(issueId);
  if (issue === null) throw new Forbidden();
  return allowed(ctx, "issues.comment", issue);
}

/** The comment and its issue, when the user may delete the comment; else `Forbidden` (403). */
export async function deletable(ctx: ResolvedContext, commentId: number): Promise<{ comment: Comment; issue: Issue }> {
  const comment = await commentById(commentId);
  const issue = comment === null ? null : await issueById(comment.issueId);
  if (comment === null || issue === null) throw new Forbidden();
  authorize(ctx, "comments.delete", { ...comment, teamId: issue.teamId });
  return { comment, issue };
}
