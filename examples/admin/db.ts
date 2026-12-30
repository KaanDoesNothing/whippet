import { Database } from "bun:sqlite";

export type Role = "admin" | "staff";
export type OrderStatus = "pending" | "paid" | "shipped" | "refunded";
export type SortKey = "name" | "email" | "role" | "createdAt";

export interface User {
  id: number;
  name: string;
  email: string;
  role: Role;
  createdAt: string;
}

export interface Order {
  id: number;
  customer: string;
  totalCents: number;
  status: OrderStatus;
  createdAt: string;
}

export interface Settings {
  storeName: string;
  supportEmail: string;
  maintenance: boolean;
}

export interface Page<T> {
  rows: T[];
  total: number;
  page: number;
  pages: number;
}

export const db = new Database(Bun.env.DATABASE_PATH ?? ":memory:", { strict: true });

db.run("PRAGMA foreign_keys = ON");
db.run(`CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  role TEXT NOT NULL CHECK (role IN ('admin','staff')),
  passwordHash TEXT, createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
db.run(`CREATE TABLE IF NOT EXISTS sessions (
  tokenHash TEXT PRIMARY KEY, userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expiresAt INTEGER NOT NULL)`);
db.run(`CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, customer TEXT NOT NULL, totalCents INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','paid','shipped','refunded')),
  createdAt TEXT NOT NULL)`);
db.run(`CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1), storeName TEXT NOT NULL,
  supportEmail TEXT NOT NULL, maintenance INTEGER NOT NULL)`);
db.run(`CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY, actor TEXT NOT NULL, message TEXT NOT NULL,
  createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);

const PAGE_SIZE = 10;
const USER_COLUMNS = "id, name, email, role, createdAt";

// Identifiers cannot be bound as parameters, so they only ever come from this map.
const SORT_COLUMNS: Record<SortKey, string> = {
  name: "name COLLATE NOCASE",
  email: "email",
  role: "role",
  createdAt: "createdAt",
};

const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;

function paginate<T>(rows: (offset: number) => T[], total: number, requested: number): Page<T> {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(1, requested), pages);
  return { rows: rows((page - 1) * PAGE_SIZE), total, page, pages };
}

export function listUsers(query: {
  q: string;
  role: Role | "all";
  sort: SortKey;
  descending: boolean;
  page: number;
}): Page<User> {
  const where = `(name LIKE $like ESCAPE '\\' OR email LIKE $like ESCAPE '\\')
    AND ($role = 'all' OR role = $role)`;
  const params = { like: likePattern(query.q), role: query.role };
  const { total } = db.query(`SELECT count(*) AS total FROM users WHERE ${where}`).get(params) as { total: number };
  const order = `${SORT_COLUMNS[query.sort]} ${query.descending ? "DESC" : "ASC"}, id`;
  const select = db.query(
    `SELECT ${USER_COLUMNS} FROM users WHERE ${where} ORDER BY ${order} LIMIT ${PAGE_SIZE} OFFSET $offset`,
  );
  return paginate((offset) => select.all({ ...params, offset }) as User[], total, query.page);
}

export const findUser = (id: number) =>
  db.query(`SELECT ${USER_COLUMNS} FROM users WHERE id = $id`).get({ id }) as User | null;

export const emailTaken = (email: string, exceptId: number | null) =>
  db.query("SELECT 1 FROM users WHERE email = $email AND id IS NOT $exceptId").get({ email, exceptId }) !== null;

export function saveUser(input: { id: number | null; name: string; email: string; role: Role }): void {
  const { id, ...fields } = input;
  if (id === null) {
    db.query("INSERT INTO users (name, email, role) VALUES ($name, $email, $role)").run(fields);
  } else {
    db.query("UPDATE users SET name = $name, email = $email, role = $role WHERE id = $id").run({ ...fields, id });
  }
}

export const deleteUser = (id: number) => db.query("DELETE FROM users WHERE id = $id").run({ id }).changes > 0;

export function listOrders(query: { status: OrderStatus | "all"; page: number }): Page<Order> {
  const where = "($status = 'all' OR status = $status)";
  const params = { status: query.status };
  const { total } = db.query(`SELECT count(*) AS total FROM orders WHERE ${where}`).get(params) as { total: number };
  const select = db.query(
    `SELECT * FROM orders WHERE ${where} ORDER BY createdAt DESC, id DESC LIMIT ${PAGE_SIZE} OFFSET $offset`,
  );
  return paginate((offset) => select.all({ ...params, offset }) as Order[], total, query.page);
}

const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ["paid"],
  paid: ["shipped", "refunded"],
  shipped: ["refunded"],
  refunded: [],
};

export const nextStatuses = (status: OrderStatus) => TRANSITIONS[status];

/** Compare-and-set: returns false if the order moved on since the page was rendered. */
export function moveOrder(id: number, from: OrderStatus, to: OrderStatus): boolean {
  if (!TRANSITIONS[from].includes(to)) return false;
  return db.query("UPDATE orders SET status = $to WHERE id = $id AND status = $from").run({ id, from, to }).changes > 0;
}

export function getStats() {
  return db
    .query(
      `SELECT count(*) AS orders,
              coalesce(sum(CASE WHEN status IN ('paid','shipped') THEN totalCents END), 0) AS revenueCents,
              coalesce(sum(status = 'pending'), 0) AS pending,
              (SELECT count(*) FROM users) AS users
       FROM orders`,
    )
    .get() as { orders: number; revenueCents: number; pending: number; users: number };
}

/** Paid and shipped revenue for the last 12 months, oldest first, with empty months as zero. */
export function revenueByMonth(): { month: string; cents: number }[] {
  return db
    .query(
      `WITH RECURSIVE n(i) AS (SELECT 11 UNION ALL SELECT i - 1 FROM n WHERE i > 0),
         months AS (SELECT strftime('%Y-%m', 'now', 'start of month', '-' || i || ' months') AS month FROM n)
       SELECT months.month, coalesce(sum(o.totalCents), 0) AS cents
       FROM months LEFT JOIN orders o
         ON strftime('%Y-%m', o.createdAt) = months.month AND o.status IN ('paid','shipped')
       GROUP BY months.month ORDER BY months.month`,
    )
    .all() as { month: string; cents: number }[];
}

export function getSettings(): Settings {
  const row = db.query("SELECT storeName, supportEmail, maintenance FROM settings WHERE id = 1").get() as {
    storeName: string;
    supportEmail: string;
    maintenance: number;
  };
  return { ...row, maintenance: row.maintenance === 1 };
}

export function saveSettings(settings: Settings): void {
  db.query(
    "UPDATE settings SET storeName = $storeName, supportEmail = $supportEmail, maintenance = $maintenance WHERE id = 1",
  ).run({ ...settings, maintenance: settings.maintenance ? 1 : 0 });
}

export const logActivity = (actor: string, message: string) =>
  db.query("INSERT INTO activity (actor, message) VALUES ($actor, $message)").run({ actor, message });

export const recentActivity = () =>
  db.query("SELECT id, actor, message, createdAt FROM activity ORDER BY id DESC LIMIT 8").all() as {
    id: number;
    actor: string;
    message: string;
    createdAt: string;
  }[];

/** Fills an empty database with invented demo data. The password comes from the environment. */
export async function seed(): Promise<void> {
  if (db.query("SELECT 1 FROM settings").get()) return;
  const password = Bun.env.ADMIN_PASSWORD;
  if (!password) throw new Error("Set ADMIN_PASSWORD before the first start");
  const hash = await Bun.password.hash(password);

  db.transaction(() => {
    db.query("INSERT INTO settings VALUES (1, 'Demo Store', 'support@example.com', 0)").run();
    const addUser = db.query("INSERT INTO users (name, email, role, passwordHash) VALUES (?, ?, ?, ?)");
    addUser.run("Demo Admin", "admin@example.com", "admin", hash);
    for (let i = 1; i <= 34; i++) addUser.run(`Staff ${i}`, `staff${i}@example.com`, "staff", null);

    const addOrder = db.query(
      "INSERT INTO orders (customer, totalCents, status, createdAt) VALUES (?, ?, ?, datetime('now', ?))",
    );
    const statuses: OrderStatus[] = ["paid", "shipped", "shipped", "refunded", "paid"];
    for (let i = 0; i < 240; i++) {
      const status = i < 9 ? "pending" : (statuses[i % statuses.length] ?? "paid");
      addOrder.run(`Customer ${(i * 7) % 90}`, 1500 + ((i * 7919) % 24000), status, `-${Math.floor(i * 1.5)} days`);
    }
  })();
}
