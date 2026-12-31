// app/notifications/comment-posted.ts
import { defineNotification, mailMessage } from "whippet-lang/notifications";
import Welcome from "../emails/Welcome.whip";

interface Author {
  readonly id: number;
  readonly email: string;
  readonly name: string;
}

export default defineNotification<{ post: string; link: string }, Author>({
  name: "comment.posted",
  via: ["mail", "database", "push"],
  // Deliver on a worker, so a slow mail server never slows the request.
  queued: true,
  toMail: (author, data) => mailMessage(Welcome, { name: author.name, link: data.link }, { subject: "New comment" }),
  toDatabase: (_, data) => ({ text: `New comment on ${data.post}`, link: data.link }),
  // The default topic is `notifications:<id>`; the detail defaults to { type, id }.
  toPush: (author) => ({ topic: `notifications:${String(author.id)}` }),
});
