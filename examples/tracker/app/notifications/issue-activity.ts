/**
 * Tells one person that they were assigned an issue or mentioned in it: an email, an entry in their inbox, and a
 * push to their open pages (the inbox in the header listens to `notifications:<id>`).
 */
import { defineNotification, mailMessage } from "whippet-lang/notifications";
import IssueActivity from "../emails/IssueActivity.whip";

export interface Recipient {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  // One of the i18n locales: the email is written in it.
  readonly locale: string;
}

export interface Activity {
  readonly kind: "assigned" | "mentioned";
  readonly actor: string;
  readonly reference: string;
  readonly title: string;
  readonly path: string;
  readonly link: string;
}

export default defineNotification<Activity, Recipient>({
  name: "issue.activity",
  via: ["mail", "database", "push"],
  toMail: (person, data) =>
    mailMessage(
      IssueActivity,
      {
        kind: data.kind,
        actor: data.actor,
        reference: data.reference,
        title: data.title,
        link: data.link,
      },
      { locale: person.locale },
    ),
  toDatabase: (_, data) => ({
    kind: data.kind,
    actor: data.actor,
    reference: data.reference,
    title: data.title,
    path: data.path,
  }),
});
