/**
 * Sizes in options: a number of bytes or a string such as `"8mb"` (docs/conventions.md). The size counterpart of
 * `parseDuration` in session/duration.ts.
 */

const UNITS = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 } as const;

/**
 * A size written as a whole number and a unit: `b`ytes, `kb`, `mb` or `gb` (powers of 1024).
 *
 * @example
 * ```ts
 * const maxFileSize: SizeString = "8mb";
 * ```
 */
export type SizeString = `${number}${keyof typeof UNITS}`;

/**
 * Converts a size option to whole bytes. Numbers are bytes. Throws for zero, negative, fractional or unreadable
 * values, naming the option, so a typo stops the server at startup.
 *
 * @example
 * ```ts
 * parseSize("8mb", "uploads.maxFileSize"); // 8388608
 * parseSize(1024, "uploads.maxFileSize"); // 1024
 * ```
 */
export function parseSize(value: number | string, option: string): number {
  if (typeof value === "number") {
    if (Number.isSafeInteger(value) && value > 0) return value;
  } else {
    const match = /^(\d{1,9})(b|kb|mb|gb)$/i.exec(value.trim());
    const unit = match?.[2]?.toLowerCase();
    if (match && unit !== undefined && unit in UNITS) {
      // `unit in UNITS` was checked on the line above.
      const bytes = Number(match[1]) * UNITS[unit as keyof typeof UNITS];
      if (bytes > 0 && Number.isSafeInteger(bytes)) return bytes;
    }
  }
  throw new Error(
    `whippet: ${option}: ${JSON.stringify(value)} is not a size. Use a positive whole number of bytes or a string ` +
      `such as "512kb", "8mb" or "1gb".`,
  );
}

/**
 * Writes a byte count for people: `"8 MB"`, `"512 KB"`, `"900 bytes"`. Used in messages such as "Choose a file
 * smaller than 2 MB."
 *
 * @example
 * ```ts
 * formatSize(2 * 1024 * 1024); // "2 MB"
 * ```
 */
export function formatSize(bytes: number): string {
  for (const [unit, size] of [
    ["GB", UNITS.gb],
    ["MB", UNITS.mb],
    ["KB", UNITS.kb],
  ] as const) {
    if (bytes >= size) {
      const value = bytes / size;
      return `${Number.isInteger(value) ? value.toString() : value.toFixed(1)} ${unit}`;
    }
  }
  return `${bytes.toString()} bytes`;
}
