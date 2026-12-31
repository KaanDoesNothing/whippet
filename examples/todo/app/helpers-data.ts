/**
 * In-memory data for the app helpers pages (decisions 0530 to 0537): a task list for optimistic updates, Undo and
 * the offline queue, a long feed for load more and polling, and a counter of renders. Shared by every visitor; the
 * browser tests reset it before each test and can make the server refuse changes.
 */

/** One task. */
export interface Task {
  readonly id: number;
  readonly title: string;
  readonly done: boolean;
}

let tasks: Task[] = [];
let nextId = 1;
let refusing = false;
let renders = 0;

/** How many items the feed has. */
export const FEED_SIZE = 35;

/**
 * Empties the tasks, adds three, and stops refusing changes.
 *
 * @example
 * ```ts
 * resetHelpersData();
 * ```
 */
export function resetHelpersData(): void {
  tasks = [];
  nextId = 1;
  refusing = false;
  renders = 0;
  for (const title of ["Water the plants", "Buy bread", "Call the bank"]) addTask(title);
}

/**
 * Makes every change fail on the server (as a broken database would), or work again.
 *
 * @example
 * ```ts
 * refuseChanges(true);
 * ```
 */
export function refuseChanges(on: boolean): void {
  refusing = on;
}

function check(): void {
  if (refusing) throw new Error("The database refused the change.");
}

/**
 * Every task, oldest first.
 *
 * @example
 * ```ts
 * listTasks(); // [{ id: 1, title: "Water the plants", done: false }, ...]
 * ```
 */
export function listTasks(): Task[] {
  return tasks;
}

/**
 * Adds a task.
 *
 * @example
 * ```ts
 * addTask("Buy milk");
 * ```
 */
export function addTask(title: string): void {
  check();
  tasks = [...tasks, { id: nextId, title, done: false }];
  nextId += 1;
}

/**
 * Marks a task done or not done.
 *
 * @example
 * ```ts
 * toggleTask(1);
 * ```
 */
export function toggleTask(id: number): void {
  check();
  tasks = tasks.map((task) => (task.id === id ? { ...task, done: !task.done } : task));
}

/**
 * Removes a task.
 *
 * @example
 * ```ts
 * removeTask(1);
 * ```
 */
export function removeTask(id: number): void {
  check();
  tasks = tasks.filter((task) => task.id !== id);
}

/**
 * The first `count` items of the feed.
 *
 * @example
 * ```ts
 * feedItems(10).length; // 10
 * ```
 */
export function feedItems(count: number): { readonly id: number; readonly label: string }[] {
  return Array.from({ length: Math.min(count, FEED_SIZE) }, (_, index) => ({
    id: index + 1,
    label: `Item ${String(index + 1)}`,
  }));
}

/**
 * Counts one render of the feed, so a test can see when polling refreshed it.
 *
 * @example
 * ```ts
 * countRender(); // 1
 * ```
 */
export function countRender(): number {
  renders += 1;
  return renders;
}

resetHelpersData();
