/**
 * Cron expressions for `scheduledTasks` (decision 0418): five fields (minute, hour, day of month, month, day of
 * week) with `*`, lists, ranges, steps and names, plus `@hourly`, `@daily`, `@weekly`, `@monthly` and `@yearly`.
 * Times are the server's local time.
 */

/**
 * A parsed cron expression: the allowed values of each field.
 *
 * @example
 * ```ts
 * const cron: Cron = parseCron("0 * * * *");
 * ```
 */
export interface Cron {
  readonly source: string;
  readonly minutes: ReadonlySet<number>;
  readonly hours: ReadonlySet<number>;
  readonly days: ReadonlySet<number>;
  readonly months: ReadonlySet<number>;
  /** 0 is Sunday; 7 is read as 0. */
  readonly weekdays: ReadonlySet<number>;
  /** Day of month and day of week were both restricted: a day matches when either does (as in Vixie cron). */
  readonly either: boolean;
}

const MACROS: Readonly<Record<string, string>> = {
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
  "@monthly": "0 0 1 * *",
  "@weekly": "0 0 * * 0",
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  "@hourly": "0 * * * *",
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

interface Field {
  readonly name: string;
  readonly min: number;
  readonly max: number;
  readonly names?: readonly string[];
  /** Added to a name's index: months count from 1. */
  readonly nameBase?: number;
}

const FIELDS: readonly Field[] = [
  { name: "minute", min: 0, max: 59 },
  { name: "hour", min: 0, max: 23 },
  { name: "day of month", min: 1, max: 31 },
  { name: "month", min: 1, max: 12, names: MONTHS, nameBase: 1 },
  { name: "day of week", min: 0, max: 7, names: WEEKDAYS, nameBase: 0 },
];

function fail(source: string, problem: string): never {
  throw new TypeError(`whippet: scheduledTasks[${JSON.stringify(source)}]: ${problem}`);
}

function valueOf(source: string, field: Field, text: string): number {
  const named = field.names?.indexOf(text.toLowerCase()) ?? -1;
  if (named >= 0) return named + (field.nameBase ?? 0);
  if (!/^\d+$/.test(text)) return fail(source, `${JSON.stringify(text)} is not a valid ${field.name}.`);
  const value = Number(text);
  if (value < field.min || value > field.max) {
    return fail(source, `${field.name} ${text} is out of range; use ${String(field.min)} to ${String(field.max)}.`);
  }
  return value;
}

function parseField(source: string, field: Field, text: string): Set<number> {
  const values = new Set<number>();
  for (const item of text.split(",")) {
    const [range = "", stepText, extra] = item.split("/");
    if (extra !== undefined || range === "")
      return fail(source, `${JSON.stringify(item)} is not a valid ${field.name}.`);
    const step = stepText === undefined ? 1 : Number(stepText);
    if (!Number.isInteger(step) || step < 1 || (stepText !== undefined && !/^\d+$/.test(stepText))) {
      return fail(source, `step ${JSON.stringify(stepText)} must be a positive whole number.`);
    }
    let from: number;
    let to: number;
    if (range === "*") {
      from = field.min;
      to = field.max;
    } else if (range.includes("-")) {
      const [a = "", b = ""] = range.split("-");
      from = valueOf(source, field, a);
      to = valueOf(source, field, b);
      if (from > to) return fail(source, `range ${range} runs backwards.`);
    } else {
      from = valueOf(source, field, range);
      // `5/15` means from 5 to the end in steps of 15.
      to = stepText === undefined ? from : field.max;
    }
    for (let value = from; value <= to; value += step) values.add(value);
  }
  return values;
}

/**
 * Parses a cron expression, or throws a `whippet: scheduledTasks[...]` error naming the field at fault.
 *
 * @example
 * ```ts
 * parseCron("*\/15 9-17 * * mon-fri"); // every 15 minutes in office hours
 * parseCron("@daily");
 * ```
 */
export function parseCron(source: string): Cron {
  const expanded = MACROS[source.trim().toLowerCase()] ?? source.trim();
  const parts = expanded.split(/\s+/);
  if (parts.length !== 5) {
    return fail(
      source,
      'needs five fields (minute hour day month weekday), such as "0 * * * *", or a macro like "@daily".',
    );
  }
  const [minutes, hours, days, months, weekdays] = FIELDS.map((field, i) => parseField(source, field, parts[i] ?? ""));
  if (minutes === undefined || hours === undefined || days === undefined || months === undefined || !weekdays) {
    return fail(source, "is incomplete.");
  }
  if (weekdays.delete(7)) weekdays.add(0);
  const cron: Cron = {
    source,
    minutes,
    hours,
    days,
    months,
    weekdays,
    either: parts[2] !== "*" && parts[4] !== "*",
  };
  if (nextRun(cron, new Date(2000, 0, 1)) === null) return fail(source, "never matches a real date.");
  return cron;
}

function dayMatches(cron: Cron, date: Date): boolean {
  const day = cron.days.has(date.getDate());
  const weekday = cron.weekdays.has(date.getDay());
  if (cron.either) return day || weekday;
  return day && weekday;
}

/**
 * The first time after `after` (to the minute, local time) that `cron` matches, or `null` when there is none in
 * the next eight years (such as `0 0 30 2 *`).
 *
 * @example
 * ```ts
 * nextRun(parseCron("0 * * * *"), new Date(2026, 0, 1, 10, 30)); // 2026-01-01 11:00 local time
 * ```
 */
export function nextRun(cron: Cron, after: Date): Date | null {
  const date = new Date(after.getTime());
  date.setSeconds(0, 0);
  date.setMinutes(date.getMinutes() + 1);
  const limit = after.getTime() + 8 * 366 * 86_400_000;
  while (date.getTime() <= limit) {
    if (!cron.months.has(date.getMonth() + 1)) {
      date.setMonth(date.getMonth() + 1, 1);
      date.setHours(0, 0, 0, 0);
    } else if (!dayMatches(cron, date)) {
      date.setDate(date.getDate() + 1);
      date.setHours(0, 0, 0, 0);
    } else if (!cron.hours.has(date.getHours())) {
      date.setHours(date.getHours() + 1, 0, 0, 0);
    } else if (!cron.minutes.has(date.getMinutes())) {
      date.setMinutes(date.getMinutes() + 1, 0, 0);
    } else {
      return date;
    }
  }
  return null;
}
