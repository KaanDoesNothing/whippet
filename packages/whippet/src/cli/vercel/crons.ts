/**
 * `scheduledTasks` as Vercel Cron Jobs (decision 0780). A function has no process that stays up to run timers, so
 * Vercel calls `GET /_whippet/cron/<n>` on each schedule and the function runs the tasks of expression `n`.
 *
 * Vercel's cron syntax has five numeric fields, no names, no macros, and does not take a day of month and a day of
 * week together. Whippet's parser already turned each expression into the sets of values it matches, so each field is
 * written back as plain numbers and ranges; an expression that restricts both day fields (a day matches when either
 * does) becomes two jobs, one per day field.
 */
import { parseCron } from "../../tasks/cron";

/** The path prefix Vercel Cron requests; the function answers it before the app. */
export const CRON_PATH = "/_whippet/cron/";

/**
 * One entry of `crons` in `.vercel/output/config.json`.
 *
 * @example
 * ```ts
 * const job: VercelCron = { path: "/_whippet/cron/0", schedule: "0 3 * * *" };
 * ```
 */
export interface VercelCron {
  readonly path: string;
  readonly schedule: string;
}

/**
 * The jobs for config.json and, for the function, the tasks each `/_whippet/cron/<n>` runs.
 *
 * @example
 * ```ts
 * const plan: VercelSchedule = { crons: [{ path: "/_whippet/cron/0", schedule: "0 * * * *" }], tasks: { 0: ["sync"] } };
 * ```
 */
export interface VercelSchedule {
  readonly crons: readonly VercelCron[];
  readonly tasks: Readonly<Record<string, readonly string[]>>;
}

/**
 * `values` as a cron field: `*` when it holds every value from `min` to `max`, else numbers and ranges.
 *
 * @example
 * ```ts
 * cronField(new Set([1, 2, 3, 5]), 0, 59); // "1-3,5"
 * ```
 */
export function cronField(values: ReadonlySet<number>, min: number, max: number): string {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === max - min + 1) return "*";
  const ranges: [number, number][] = [];
  for (const value of sorted) {
    const last = ranges.at(-1);
    if (last !== undefined && value === last[1] + 1) last[1] = value;
    else ranges.push([value, value]);
  }
  return ranges.map(([from, to]) => (from === to ? String(from) : `${String(from)}-${String(to)}`)).join(",");
}

/**
 * Vercel schedules for one Whippet cron expression: one, or two when it restricts both day fields.
 *
 * @example
 * ```ts
 * vercelSchedules("@daily"); // ["0 0 * * *"]
 * vercelSchedules("0 9 1 * mon"); // ["0 9 1 * *", "0 9 * * 1"]
 * ```
 */
export function vercelSchedules(expression: string): string[] {
  const cron = parseCron(expression);
  const head = `${cronField(cron.minutes, 0, 59)} ${cronField(cron.hours, 0, 23)}`;
  const days = cronField(cron.days, 1, 31);
  const months = cronField(cron.months, 1, 12);
  // parseCron already reads a `7` as Sunday, `0`.
  const week = cronField(cron.weekdays, 0, 6);
  if (cron.either) return [`${head} ${days} ${months} *`, `${head} * ${months} ${week}`];
  return [`${head} ${days} ${months} ${week}`];
}

/**
 * Turns the `scheduledTasks` option into Vercel Cron Jobs and the table the function reads. Expressions are taken in
 * the order of the option; an invalid one throws the scheduler's own `whippet: scheduledTasks[...]` error.
 *
 * @example
 * ```ts
 * vercelSchedule({ "0 3 * * *": "cleanup" });
 * // { crons: [{ path: "/_whippet/cron/0", schedule: "0 3 * * *" }], tasks: { 0: ["cleanup"] } }
 * ```
 */
export function vercelSchedule(option: unknown): VercelSchedule {
  if (option === undefined || option === null) return { crons: [], tasks: {} };
  if (typeof option !== "object" || Array.isArray(option)) {
    throw new TypeError('whippet: scheduledTasks: must be an object such as { "0 * * * *": ["cleanup"] }.');
  }
  const crons: VercelCron[] = [];
  const tasks: Record<string, readonly string[]> = {};
  for (const [index, [expression, names]] of Object.entries(option).entries()) {
    const list: unknown[] = Array.isArray(names) ? names : [names];
    if (!list.every((name): name is string => typeof name === "string")) {
      throw new TypeError(`whippet: scheduledTasks[${JSON.stringify(expression)}]: name tasks as strings.`);
    }
    const path = `${CRON_PATH}${String(index)}`;
    tasks[String(index)] = list;
    for (const schedule of vercelSchedules(expression)) crons.push({ path, schedule });
  }
  return { crons, tasks };
}
