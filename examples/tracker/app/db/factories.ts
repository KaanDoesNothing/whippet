/**
 * Fake rows for development and tests: invented people, teams, projects and issues. The fake helper is seeded, so the
 * same seed gives the same rows every run.
 */
import { defineFactory } from "whippet-lang/data";
import { comments, issues, labels, projects, teams } from "../models";

export const teamFactory = defineFactory(teams, (fake, index) => ({
  name: `${fake.lastName()} ${fake.pick(["Labs", "Works", "Studio", "Collective"])}`,
  slug: `team-${String(index + 1)}`,
}));

export const projectFactory = defineFactory(projects, (fake, index) => ({
  teamId: 1,
  key: `P${String.fromCharCode(65 + (index % 26))}${String(index)}`.slice(0, 10),
  name: fake.words(2),
  description: fake.sentence(),
}));

export const labelFactory = defineFactory(labels, (fake, index) => ({
  projectId: 1,
  name: ["bug", "feature", "docs", "question", "design"][index % 5] ?? fake.word(),
  color: ["#dc2626", "#2563eb", "#16a34a", "#9333ea", "#ea580c"][index % 5] ?? "#64748b",
}));

export const issueFactory = defineFactory(issues, (fake, index) => ({
  teamId: 1,
  projectId: 1,
  number: index + 1,
  title: fake.sentence(5).replace(/\.$/, ""),
  body: `${fake.paragraph()}\n\n- ${fake.sentence()}\n- ${fake.sentence()}`,
  status: fake.pick(["open", "open", "closed"] as const),
  priority: fake.pick(["low", "medium", "high"] as const),
  authorId: "",
  assigneeId: null,
  closedAt: null,
}));

export const commentFactory = defineFactory(comments, (fake) => ({
  issueId: 1,
  authorId: "",
  body: fake.paragraph(),
  fileKey: null,
  fileName: null,
  fileType: null,
}));
