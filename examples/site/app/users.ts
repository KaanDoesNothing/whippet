/** A user of the example site. */
export interface User {
  readonly id: number;
  readonly name: string;
  readonly bio: string;
}

const USERS: readonly User[] = [
  { id: 1, name: "Ada Lovelace", bio: "Wrote the first published program." },
  { id: 2, name: "Grace Hopper", bio: "Built the first compiler." },
];

/** Every user, for the index page. */
export function listUsers(): readonly User[] {
  return USERS;
}

/** The user with `id`, or `undefined`; pages turn that into a 404 with `?? notFound()`. */
export function findUser(id: number): User | undefined {
  return USERS.find((user) => user.id === id);
}
