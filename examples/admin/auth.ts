import { redirect } from "whippet-lang";
import { db, findUser, type Role, type User } from "./db";

const SESSION_MS = 8 * 60 * 60 * 1000;

const digest = (token: string) => new Bun.CryptoHasher("sha256").update(token).digest("hex");

// Verified when the email is unknown, so response time does not reveal which emails exist.
const dummyHash = await Bun.password.hash(crypto.randomUUID());

/** Returns a new session token, or null if the credentials are wrong. */
export async function signIn(email: string, password: string): Promise<string | null> {
  const row = db.query("SELECT id, passwordHash FROM users WHERE email = $email").get({ email }) as {
    id: number;
    passwordHash: string | null;
  } | null;
  const valid = await Bun.password.verify(password, row?.passwordHash ?? dummyHash);
  if (!row?.passwordHash || !valid) return null;

  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
  db.query("INSERT INTO sessions VALUES ($hash, $userId, $expiresAt)").run({
    hash: digest(token),
    userId: row.id,
    expiresAt: Date.now() + SESSION_MS,
  });
  return token;
}

export function currentUser(token: string | undefined): User | null {
  if (!token) return null;
  const session = db
    .query("SELECT userId FROM sessions WHERE tokenHash = $hash AND expiresAt > $now")
    .get({ hash: digest(token), now: Date.now() }) as { userId: number } | null;
  return session && findUser(session.userId);
}

export function signOut(token: string | undefined): void {
  if (token) db.query("DELETE FROM sessions WHERE tokenHash = $hash").run({ hash: digest(token) });
}

/** For `guard`: runs on mount and again before every action. */
export function requireUser(ctx: { user: User | null }): User {
  if (!ctx.user) throw redirect("/login");
  return ctx.user;
}

export function requireRole(ctx: { user: User | null }, role: Role): User {
  const user = requireUser(ctx);
  if (user.role !== role) throw redirect("/admin");
  return user;
}
