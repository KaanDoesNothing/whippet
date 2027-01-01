/** What the layout needs for the command menu: every project of the visitor's teams. */
import db from "./db";

export interface ProjectLink {
  readonly key: string;
  readonly name: string;
  readonly team: string;
}

export async function projectsForUser(userId: string): Promise<ProjectLink[]> {
  const memberships = await db.members.where({ userId }).all();
  if (memberships.length === 0) return [];
  const teamIds = memberships.map((member) => member.teamId);
  const projects = await db.projects.where({ teamId: teamIds }).with("team").orderBy("key").all();
  return projects.map((project) => ({ key: project.key, name: project.name, team: project.team?.name ?? "" }));
}
