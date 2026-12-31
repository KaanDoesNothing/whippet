/**
 * Durations in options: a number of seconds (as in a cookie's `Max-Age`) or a string such as `"8h"`.
 */

const UNITS = { s: 1, m: 60, h: 3600, d: 86_400, w: 604_800 } as const;

/**
 * A duration written as a whole number and a unit: `s`econds, `m`inutes, `h`ours, `d`ays or `w`eeks.
 *
 * @example
 * ```ts
 * const maxAge: DurationString = "8h";
 * ```
 */
export type DurationString = `${number}${keyof typeof UNITS}`;

/**
 * Converts a duration option to whole seconds. Numbers are seconds. Throws for zero, negative, fractional or
 * unreadable values, naming the option, so a typo stops the server at startup.
 *
 * @example
 * ```ts
 * parseDuration("8h", "session.maxAge"); // 28800
 * parseDuration(90, "rateLimit({ window })"); // 90
 * ```
 */
export function parseDuration(value: number | string, option: string): number {
  if (typeof value === "number") {
    if (Number.isSafeInteger(value) && value > 0) return value;
  } else {
    const match = /^(\d{1,9})([smhdw])$/.exec(value);
    const unit = match?.[2];
    if (match && unit && unit in UNITS) {
      // `unit in UNITS` was checked on the line above.
      const seconds = Number(match[1]) * UNITS[unit as keyof typeof UNITS];
      if (seconds > 0) return seconds;
    }
  }
  throw new Error(
    `whippet: ${option}: ${JSON.stringify(value)} is not a duration. Use a positive whole number of seconds or a ` +
      `string such as "30m", "8h" or "7d".`,
  );
}
