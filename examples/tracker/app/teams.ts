/**
 * Teams and their members. The members table is the source of truth; after every change the account's
 * `data.teams` is written again from it, so the synchronous rules in app/policies.ts see the current roles on the
 * next request.
 */
import { accountStore } from "./accounts";
import db from "./db";
import type { Member, Person, Role, Team } from "./models";

/** Writes the account's `data.teams` from its memberships. */
export async function syncRoles(userId: string): Promise<void> {
  const user = await accountStore.findUserById(userId);
  if (user === null) return;
  const rows = await db.members.where({ userId }).all();
  const teams = Object.fromEntries(rows.map((row) => [String(row.teamId), row.role]));
  await accountStore.updateUser(userId, { data: { ...user.data, teams } });
}

/** Thrown for a change the rules of teams forbid; its message is shown to the user. */
export class TeamError extends Error {}

/** A new team with its creator as owner. */
export async function createTeam(ownerId: string, name: string, slug: string): Promise<Team> {
  const taken = await db.teams.where({ slug }).exists();
  if (taken) throw new TeamError("That address is taken.");
  const team = await db.transaction(async (tx) => {
    const created = await tx.teams.insert({ name, slug });
    await tx.members.insert({ teamId: created.id, userId: ownerId, role: "owner" });
    return created;
  });
  await syncRoles(ownerId);
  return team;
}

/** The teams the user belongs to, with the role, by name. */
export async function teamsOf(userId: string): Promise<(Member & { team: Team | null })[]> {
  const rows = await db.members.where({ userId }).with("team").all();
  return rows.sort((a, b) => (a.team?.name ?? "").localeCompare(b.team?.name ?? ""));
}

export async function teamById(id: number): Promise<Team | null> {
  return db.teams.find(id);
}

export async function teamBySlug(slug: string): Promise<Team | null> {
  return db.teams.where({ slug }).first();
}

/** The members of a team with their names, owners first. */
export async function membersOf(teamId: number): Promise<(Member & { person: Person | null })[]> {
  const order: Record<Role, number> = { owner: 0, member: 1, viewer: 2 };
  const rows = await db.members.where({ teamId }).with("person").all();
  return rows.sort(
    (a, b) => order[a.role] - order[b.role] || (a.person?.name ?? "").localeCompare(b.person?.name ?? ""),
  );
}

/** Adds someone who has an account, by email. */
export async function addMember(teamId: number, email: string, role: Role): Promise<void> {
  const person = await db.people.where({ email: email.trim().toLowerCase() }).first();
  if (person === null) throw new TeamError("Nobody has an account with that email yet.");
  if (await db.members.where({ teamId, userId: person.id }).exists()) throw new TeamError("Already a member.");
  await db.members.insert({ teamId, userId: person.id, role });
  await syncRoles(person.id);
}

async function ownersLeft(teamId: number, without: string): Promise<number> {
  return db.members.where({ teamId, role: "owner", userId: { ne: without } }).count();
}

/** Changes a member's role; a team always keeps an owner. */
export async function setRole(teamId: number, userId: string, role: Role): Promise<void> {
  if (role !== "owner" && (await ownersLeft(teamId, userId)) === 0) throw new TeamError("A team needs an owner.");
  await db.members.where({ teamId, userId }).update({ role });
  await syncRoles(userId);
}

/** Removes a member; a team always keeps an owner. */
export async function removeMember(teamId: number, userId: string): Promise<void> {
  if ((await ownersLeft(teamId, userId)) === 0) throw new TeamError("A team needs an owner.");
  await db.members.where({ teamId, userId }).delete();
  await syncRoles(userId);
}
