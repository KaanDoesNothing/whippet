/**
 * The todo example's storage: an in-memory SQLite database, one list per visitor. Every query takes the visitor,
 * so an id from another visitor's list matches nothing.
 */
import { Database } from "bun:sqlite";

/** One task. */
export interface Todo {
  readonly id: number;
  readonly title: string;
  readonly done: boolean;
}

const db = new Database(":memory:", { strict: true });
db.run(`create table todos (
  id integer primary key autoincrement,
  visitor text not null,
  title text not null,
  done integer not null default 0
)`);
db.run("create index todos_visitor on todos (visitor, id)");

const list = db.query<{ id: number; title: string; done: number }, { visitor: string }>(
  "select id, title, done from todos where visitor = $visitor order by id",
);
const insert = db.query("insert into todos (visitor, title) values ($visitor, $title)");
const toggle = db.query("update todos set done = 1 - done where visitor = $visitor and id = $id");
const remove = db.query("delete from todos where visitor = $visitor and id = $id");

/**
 * The visitor's tasks, oldest first.
 *
 * @example
 * ```ts
 * listTodos("visitor-1"); // [{ id: 1, title: "Buy milk", done: false }]
 * ```
 */
export function listTodos(visitor: string): Todo[] {
  return list.all({ visitor }).map((row) => ({ id: row.id, title: row.title, done: row.done === 1 }));
}

/**
 * Adds a task to the visitor's list.
 *
 * @example
 * ```ts
 * addTodo("visitor-1", "Buy milk");
 * ```
 */
export function addTodo(visitor: string, title: string): void {
  insert.run({ visitor, title });
}

/**
 * Marks one of the visitor's tasks done, or not done again.
 *
 * @example
 * ```ts
 * toggleTodo("visitor-1", 1);
 * ```
 */
export function toggleTodo(visitor: string, id: number): void {
  toggle.run({ visitor, id });
}

/**
 * Removes one of the visitor's tasks.
 *
 * @example
 * ```ts
 * removeTodo("visitor-1", 1);
 * ```
 */
export function removeTodo(visitor: string, id: number): void {
  remove.run({ visitor, id });
}
