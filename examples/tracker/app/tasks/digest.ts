/**
 * The weekly digest, scheduled in whippet.config.ts (Monday 07:00): each person who keeps the digest on gets the
 * open issues assigned to them, in their language. Two queries in all, whatever the number of people. Run it by
 * hand with `bunx whippet task run digest`.
 */
import { defineTask } from "whippet-lang/app";
import { sendEmail } from "whippet-lang/email";
import db from "../db";
import Digest from "../emails/Digest.whip";
import { siteUrl } from "whippet-lang/app";

export default defineTask({
  meta: { description: "Emails each person the open issues assigned to them" },
  async run({ log }) {
    const people = await db.primary.people.where({ digest: true }).all();
    if (people.length === 0) return { sent: 0 };
    const open = await db.primary.issues
      .where({ status: "open", assigneeId: people.map((person) => person.id) })
      .with("project")
      .orderBy("updatedAt", "desc")
      .all();
    let sent = 0;
    for (const person of people) {
      const issues = open
        .filter((issue) => issue.assigneeId === person.id && issue.project !== null)
        .map((issue) => {
          const reference = `${issue.project?.key ?? ""}-${String(issue.number)}`;
          return { reference, title: issue.title, link: siteUrl(`/issues/${reference}`) };
        });
      // Nobody wants a digest about nothing every week.
      if (issues.length === 0) continue;
      await sendEmail(Digest, { name: person.name, issues }, { to: person.email, locale: person.locale });
      sent += 1;
    }
    log.info("digest sent", { sent });
    return { sent };
  },
});
