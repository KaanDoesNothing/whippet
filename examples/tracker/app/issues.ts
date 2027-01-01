/**
 * Projects, issues, labels and comments: every query and write of the tracker's core. Lists load authors,
 * assignees and labels with `with(...)` and one `IN` query each, never one query per row. After each write the
 * module publishes `project:<id>` and `issue:<id>`, the topics the live components listen to.
 */
import { enqueue } from "whippet-lang/jobs";
import { publish } from "whippet-lang/realtime";
import { sql, type Page } from "whippet-lang/data";
import db, { type Data } from "./db";
import notifyPeople from "./jobs/notify-people";
import type { Comment, Issue, Label, Person, Priority, Project, Status } from "./models";

/** A label with its name and colour, as lists show it. */
export type IssueLabel = Pick<Label, "id" | "name" | "color">;

/** An issue with the people and labels a list shows. */
export type IssueRow = Issue & {
  readonly author: Person | null;
  readonly assignee: Person | null;
  readonly labels: readonly IssueLabel[];
};

export type CommentRow = Comment & { readonly author: Person | null };

/** What the issue list may be filtered by; every field comes from the visitor and is checked by a schema. */
export interface IssueFilters {
  readonly q?: string;
  readonly status?: Status | "all";
  readonly labelId?: number | null;
  readonly assigneeId?: string | null;
  readonly page?: number;
}

export const PER_PAGE = 20;

/** `%` and `_` match themselves: the search is for text, not patterns. */
const likeText = (text: string): string => `%${text.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;

async function publishChange(issue: Pick<Issue, "id" | "projectId">): Promise<void> {
  await publish(`project:${String(issue.projectId)}`);
  await publish(`issue:${String(issue.id)}`);
}

export async function projectByKey(key: string): Promise<Project | null> {
  return db.projects.where({ key: key.toUpperCase() }).first();
}

export async function projectById(id: number): Promise<Project | null> {
  return db.projects.find(id);
}

export async function projectsOf(teamId: number): Promise<Project[]> {
  return db.projects.where({ teamId }).orderBy("name").all();
}

export async function createProject(teamId: number, key: string, name: string, description: string): Promise<Project> {
  return db.projects.insert({ teamId, key: key.toUpperCase(), name, description });
}

export async function labelsOf(projectId: number): Promise<Label[]> {
  return db.labels.where({ projectId }).orderBy("name").all();
}

export async function createLabel(projectId: number, name: string, color: string): Promise<Label> {
  const label = await db.labels.insert({ projectId, name, color });
  // The issue list of the project offers it as a filter at once.
  await publish(`project:${String(projectId)}`);
  return label;
}

/** The labels of each issue, in one query for all of them. */
async function labelsFor(data: Data, ids: readonly number[]): Promise<Map<number, IssueLabel[]>> {
  const byIssue = new Map<number, IssueLabel[]>();
  if (ids.length === 0) return byIssue;
  const links = await data.issueLabels
    .where({ issueId: [...ids] })
    .with("label")
    .all();
  for (const link of links) {
    if (link.label === null) continue;
    const list = byIssue.get(link.issueId) ?? [];
    list.push({ id: link.label.id, name: link.label.name, color: link.label.color });
    byIssue.set(link.issueId, list);
  }
  for (const list of byIssue.values()) list.sort((a, b) => a.name.localeCompare(b.name));
  return byIssue;
}

/**
 * One page of a project's issues, newest activity first. `signal` stops the queries when the visitor leaves.
 */
export async function listIssues(
  projectId: number,
  filters: IssueFilters,
  signal?: AbortSignal,
): Promise<Page<IssueRow>> {
  const data = signal === undefined ? db : db.withSignal(signal);
  let query = data.issues.where({ projectId }).with("author", "assignee");
  const status = filters.status ?? "open";
  if (status !== "all") query = query.where({ status });
  if (filters.assigneeId !== undefined && filters.assigneeId !== null)
    query = query.where({ assigneeId: filters.assigneeId });
  const q = filters.q?.trim() ?? "";
  if (q !== "") {
    const number = /^#?(\d+)$/.exec(q)?.[1];
    query =
      number === undefined
        ? query.where(sql`("title" LIKE ${likeText(q)} ESCAPE '\\' OR "body" LIKE ${likeText(q)} ESCAPE '\\')`)
        : query.where({ number: Number(number) });
  }
  if (filters.labelId !== undefined && filters.labelId !== null) {
    query = query.where(sql`"id" IN (SELECT "issueId" FROM "issueLabels" WHERE "labelId" = ${filters.labelId})`);
  }
  const page = await query
    .orderBy("updatedAt", "desc")
    .orderBy("id", "desc")
    .paginate(filters.page ?? 1, PER_PAGE);
  const labels = await labelsFor(
    data,
    page.rows.map((row) => row.id),
  );
  return { ...page, rows: page.rows.map((row) => ({ ...row, labels: labels.get(row.id) ?? [] })) };
}

/** An issue by its project key and number, as in `WEB-12`. */
export async function findIssue(project: Pick<Project, "id">, number: number): Promise<IssueRow | null> {
  const issue = await db.issues.where({ projectId: project.id, number }).with("author", "assignee").first();
  if (issue === null) return null;
  const labels = await labelsFor(db, [issue.id]);
  return { ...issue, labels: labels.get(issue.id) ?? [] };
}

export async function issueById(id: number): Promise<Issue | null> {
  return db.issues.find(id);
}

/** What a new issue takes. */
export interface NewIssue {
  readonly title: string;
  readonly body: string;
  readonly priority: Priority;
  readonly assigneeId: string | null;
  readonly labelIds: readonly number[];
}

/** Files an issue under the next number of its project, then tells the assignee. */
export async function createIssue(project: Project, authorId: string, input: NewIssue): Promise<Issue> {
  const labelIds = await validLabels(project.id, input.labelIds);
  const issue = await db.transaction(async (tx) => {
    const last = await tx.issues.where({ projectId: project.id }).orderBy("number", "desc").first();
    const created = await tx.issues.insert({
      teamId: project.teamId,
      projectId: project.id,
      number: (last?.number ?? 0) + 1,
      title: input.title,
      body: input.body,
      priority: input.priority,
      authorId,
      assigneeId: input.assigneeId,
      closedAt: null,
    });
    if (labelIds.length > 0) {
      await tx.issueLabels.insertMany(labelIds.map((labelId) => ({ issueId: created.id, labelId })));
    }
    return created;
  });
  await publishChange(issue);
  await tellPeople(issue, authorId, input.body, input.assigneeId);
  return issue;
}

async function validLabels(projectId: number, ids: readonly number[]): Promise<number[]> {
  if (ids.length === 0) return [];
  const found = await db.labels.where({ projectId, id: [...new Set(ids)] }).all();
  return found.map((label) => label.id);
}

/** What an edit may change. */
export interface IssuePatch {
  readonly title?: string;
  readonly body?: string;
  readonly priority?: Priority;
  readonly assigneeId?: string | null;
}

export async function updateIssue(issue: Issue, actorId: string, patch: IssuePatch): Promise<Issue | null> {
  const updated = await db.issues.update(issue.id, patch);
  if (updated === null) return null;
  await publishChange(updated);
  const newAssignee = patch.assigneeId !== undefined && patch.assigneeId !== issue.assigneeId ? patch.assigneeId : null;
  const newBody = patch.body !== undefined && patch.body !== issue.body ? patch.body : "";
  await tellPeople(updated, actorId, newBody, newAssignee);
  return updated;
}

export async function setStatus(issue: Issue, status: Status): Promise<void> {
  await db.issues.update(issue.id, { status, closedAt: status === "closed" ? new Date() : null });
  await publishChange(issue);
}

/** Adds or removes one label. */
export async function toggleLabel(issue: Issue, labelId: number): Promise<void> {
  const [label] = await validLabels(issue.projectId, [labelId]);
  if (label === undefined) return;
  const removed = await db.issueLabels.where({ issueId: issue.id, labelId: label }).delete();
  if (removed.length === 0) await db.issueLabels.insert({ issueId: issue.id, labelId: label });
  // The issue counts as changed, so lists sorted by activity move it up.
  await db.issues.update(issue.id, {});
  await publishChange(issue);
}

export async function listComments(issueId: number): Promise<CommentRow[]> {
  return db.comments.where({ issueId }).with("author").orderBy("createdAt").orderBy("id").all();
}

/** A file attached to a comment. */
export interface Attachment {
  readonly key: string;
  readonly name: string;
  readonly type: string;
}

export async function addComment(
  issue: Issue,
  authorId: string,
  body: string,
  file: Attachment | null,
): Promise<Comment> {
  const comment = await db.comments.insert({
    issueId: issue.id,
    authorId,
    body,
    fileKey: file?.key ?? null,
    fileName: file?.name ?? null,
    fileType: file?.type ?? null,
  });
  await db.issues.update(issue.id, {});
  await publishChange(issue);
  await tellPeople(issue, authorId, body, null);
  return comment;
}

export async function deleteComment(comment: Comment, issue: Issue): Promise<void> {
  await db.comments.delete(comment.id);
  await publishChange(issue);
}

export async function commentById(id: number): Promise<Comment | null> {
  return db.comments.find(id);
}

/**
 * `@ada` mentions the team member whose email starts with `ada@`. Mentions of people outside the team are
 * ignored, so a comment cannot probe who has an account.
 */
export function mentionedHandles(text: string): string[] {
  const handles = new Set<string>();
  for (const match of text.matchAll(/(?:^|[^\w@])@([a-z0-9._-]{1,64})/gi)) {
    const handle = match[1];
    // A sentence may end right after a mention: "thanks @ada."
    if (handle !== undefined) handles.add(handle.replace(/[._-]+$/, "").toLowerCase());
  }
  return [...handles];
}

/** Queues the emails: the new assignee, and everyone mentioned, never the person who acted. */
async function tellPeople(issue: Issue, actorId: string, text: string, assigneeId: string | null): Promise<void> {
  const handles = mentionedHandles(text);
  if (handles.length === 0 && (assigneeId === null || assigneeId === actorId)) return;
  await enqueue(notifyPeople, { issueId: issue.id, actorId, handles, assigneeId });
}
