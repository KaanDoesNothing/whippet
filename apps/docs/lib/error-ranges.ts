/**
 * Error codes are grouped by their first digit. The error index and the sidebar both show these groups,
 * so the names are written once, here.
 */
import type { ErrorDoc } from "./errors";

/** One range of codes, for example 1xxx. */
export interface ErrorRange {
  /** `1xxx`. */
  readonly label: string;
  /** What the codes in the range are about. */
  readonly title: string;
  readonly errors: readonly ErrorDoc[];
}

const NAMES: Readonly<Record<string, string>> = {
  "1": "Indentation and layout",
  "2": "Parsing",
  "3": "Analysis",
  "4": "Security",
  "5": "Types, from whippet check",
  "6": "Markdown",
  "9": "Not built yet",
};

/**
 * Splits the error docs into ranges, in code order. A range without a name yet is still shown, as "Other".
 *
 * @example
 * errorRanges(errorDocs)[0]; // { label: "1xxx", title: "Indentation and layout", errors: [...] }
 */
export function errorRanges(errors: readonly ErrorDoc[]): ErrorRange[] {
  const byDigit = new Map<string, ErrorDoc[]>();
  for (const error of [...errors].sort((a, b) => a.code.localeCompare(b.code))) {
    const digit = error.code.charAt(4);
    byDigit.set(digit, [...(byDigit.get(digit) ?? []), error]);
  }
  return [...byDigit].map(([digit, list]) => ({ label: `${digit}xxx`, title: NAMES[digit] ?? "Other", errors: list }));
}

/**
 * The numbers inside a range that no code has, such as `WHIP3022`: numbers left free while two features were built
 * at once. They are listed on the error index so a reader does not look for a missing page; codes are never reused.
 *
 * @example
 * numberingGaps(errorRanges(errorDocs)[2]!.errors); // ["WHIP3022", "WHIP3023", ...]
 */
export function numberingGaps(errors: readonly ErrorDoc[]): string[] {
  const numbers = errors.map((error) => Number(error.code.slice(4))).sort((a, b) => a - b);
  const gaps: string[] = [];
  for (let i = 1; i < numbers.length; i += 1) {
    for (let missing = (numbers[i - 1] ?? 0) + 1; missing < (numbers[i] ?? 0); missing += 1) {
      gaps.push(`WHIP${String(missing)}`);
    }
  }
  return gaps;
}
