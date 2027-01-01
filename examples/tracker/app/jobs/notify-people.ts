/**
 * Tells people about an issue after the request that changed it: the new assignee, and the team members mentioned
 * with `@handle` in the text. Runs on a job worker, so a slow mail server never slows a page, and is retried with
 * backoff when it fails. Safe to repeat: a retry sends the notifications again at worst, never to strangers.
 */
import { t } from "elysia";
import { defineJob } from "whippet-lang/jobs";
import { notify } from "whippet-lang/notifications";
import db from "../db";
import issueActivity, { type Recipient } from "../notifications/issue-activity";
import { siteUrl } from "whippet-lang/app";

export default defineJob({
  name: "issues:notify",
  schema: t.Object({
    issueId: t.Integer(),
    actorId: t.String({ maxLength: 64 }),
    handles: t.Array(t.String({ maxLength: 64 }), { maxItems: 20 }),
    assigneeId: t.Nullable(t.String({ maxLength: 64 })),
  }),
  retries: 3,
  timeout: "30s",
  async run({ issueId, actorId, handles, assigneeId }, ctx) {
    // Read from the primary: with Postgres replicas a job has no request that wrote, so a replica may lag.
    const issue = await db.primary.issues.where({ id: issueId }).with("project").first();
    if (issue === null || issue.project === null) return { sent: 0 };
    const actor = await db.primary.people.find(actorId);
    const team = await db.primary.members.where({ teamId: issue.project.teamId }).with("person").all();
    const reference = `${issue.project.key}-${String(issue.number)}`;
    const path = `/issues/${reference}`;
    const base = { actor: actor?.name ?? "Someone", reference, title: issue.title, path, link: siteUrl(path) };
    const recipient = (person: NonNullable<(typeof team)[number]["person"]>): Recipient => ({
      id: person.id,
      email: person.email,
      name: person.name,
      locale: person.locale,
    });
    let sent = 0;
    for (const member of team) {
      const person = member.person;
      if (person === null || person.id === actorId) continue;
      if (person.id === assigneeId) {
        await notify(recipient(person), issueActivity, { ...base, kind: "assigned" });
        sent += 1;
      } else if (handles.includes(person.email.split("@")[0]?.toLowerCase() ?? "")) {
        await notify(recipient(person), issueActivity, { ...base, kind: "mentioned" });
        sent += 1;
      }
    }
    ctx.log.info("issue notifications sent", { reference, sent });
    return { sent };
  },
});
