/**
 * `bunx whippet db seed`: a demo team with three invented people (password "correct horse battery"), two projects,
 * labels, forty issues and some comments. Run it on an empty database (`bunx whippet db fresh` first).
 */
import { defineSeeder } from "whippet-lang/data";
import { hashPassword } from "whippet-lang/auth";
import { accountStore } from "../accounts";
import type { Data } from "../db";
import { syncRoles } from "../teams";
import { commentFactory, issueFactory, labelFactory, projectFactory, teamFactory } from "./factories";

export const DEMO_PASSWORD = "correct horse battery";

const PEOPLE = [
  { name: "Ada Demo", email: "ada@example.com", role: "owner" },
  { name: "Grace Demo", email: "grace@example.com", role: "member" },
  { name: "Linus Demo", email: "linus@example.com", role: "viewer" },
] as const;

export default defineSeeder<Data>(async (db) => {
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const ids: string[] = [];
  for (const person of PEOPLE) {
    const user =
      (await accountStore.findUserByEmail(person.email)) ??
      (await accountStore.createUser({
        email: person.email,
        name: person.name,
        passwordHash,
        emailVerifiedAt: Date.now(),
      }));
    if (user === null) throw new Error(`Could not create ${person.email}.`);
    await db.people.insert({ id: user.id, name: person.name, email: person.email });
    ids.push(user.id);
  }
  const team = await teamFactory.create(db, { name: "Demo Team", slug: "demo" });
  await db.members.insertMany(
    PEOPLE.map((person, index) => ({ teamId: team.id, userId: ids[index] ?? "", role: person.role })),
  );
  for (const id of ids) await syncRoles(id);

  const web = await projectFactory.create(db, { teamId: team.id, key: "WEB", name: "Website" });
  await projectFactory.create(db, { teamId: team.id, key: "API", name: "Public API" });
  const tags = await labelFactory.createMany(db, 4, { projectId: web.id });
  const people = [...ids, null];
  const filed = [];
  for (let n = 0; n < 40; n += 1) {
    filed.push(
      await issueFactory.create(db, {
        teamId: team.id,
        projectId: web.id,
        number: n + 1,
        authorId: ids[n % ids.length] ?? "",
        assigneeId: people[n % people.length] ?? null,
      }),
    );
  }
  await db.issueLabels.insertMany(
    filed.flatMap((issue, index) => {
      const tag = tags[index % tags.length];
      return tag === undefined ? [] : [{ issueId: issue.id, labelId: tag.id }];
    }),
  );
  for (const issue of filed.slice(0, 10)) {
    await commentFactory.createMany(db, 2, { issueId: issue.id, authorId: ids[issue.number % ids.length] ?? "" });
  }
});
