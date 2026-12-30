import { hashPassword } from "whippet-lang/auth";

/** A user of the example site. */
export interface User {
  readonly id: number;
  readonly name: string;
  readonly bio: string;
  readonly email: string;
}

const USERS: readonly User[] = [
  { id: 1, name: "Ada Lovelace", bio: "Wrote the first published program.", email: "ada@example.com" },
  { id: 2, name: "Grace Hopper", bio: "Built the first compiler.", email: "grace@example.com" },
];

/**
 * DEMO ONLY. Every user shares one password, from `DEMO_PASSWORD` or the fixed value below, so the example runs
 * with no setup. A real app stores one `hashPassword()` result per user in its database and has no shared password.
 */
export const DEMO_PASSWORD = Bun.env.DEMO_PASSWORD ?? "demo-password";

// Hashed once, on the first sign-in, as a real app would have done when the password was set.
let demoHash: Promise<string> | undefined;

/** Every user, for the index page. */
export function listUsers(): readonly User[] {
  return USERS;
}

/** The user with `id`, or `undefined`; pages turn that into a 404 with `?? notFound()`. */
export function findUser(id: number): User | undefined {
  return USERS.find((user) => user.id === id);
}

/** The user with `email` and their password hash, or `null` for an unknown address. */
export async function findLogin(email: string): Promise<{ user: User; passwordHash: string } | null> {
  const user = USERS.find((candidate) => candidate.email === email.trim().toLowerCase());
  if (user === undefined) return null;
  demoHash ??= hashPassword(DEMO_PASSWORD);
  return { user, passwordHash: await demoHash };
}

/** Throws on purpose: the `/oops` page calls it to show `error.whip`. */
export function failOnPurpose(): string {
  throw new Error("The /oops page fails on purpose.");
}
