/**
 * The decision records in `docs/decisions`, listed on the contributing page from the files themselves, so the list is
 * never out of date (decision 0338).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "./paths";
import { REPOSITORY_URL } from "./site";

/** One record: its number, title, status word and link. */
export interface DecisionRecord {
  readonly number: string;
  readonly title: string;
  /** The first word after `**Status:**`, such as `accepted` or `open`. */
  readonly status: string;
  readonly href: string;
}

/**
 * Every record, in number order. A file without a `# NNNN: Title` first line fails the build.
 *
 * @example
 * decisionRecords()[0]; // { number: "0001", title: "Pin TypeScript to 6.0.x", status: "accepted", href: "..." }
 */
export function decisionRecords(): DecisionRecord[] {
  const dir = join(REPO_ROOT, "docs/decisions");
  return readdirSync(dir)
    .filter((name) => /^\d{4}-.+\.md$/.test(name))
    .sort()
    .map((name) => {
      const text = readFileSync(join(dir, name), "utf8");
      const heading = /^# (\d{4}): (.+)$/m.exec(text);
      if (heading === null) throw new Error(`docs/decisions/${name} does not start with "# NNNN: Title"`);
      const status = /\*\*Status:\*\*\s*([A-Za-z-]+)/.exec(text)?.[1]?.toLowerCase() ?? "unknown";
      return {
        number: heading[1] ?? "",
        title: heading[2]?.replaceAll("`", "") ?? "",
        status,
        href: `${REPOSITORY_URL}/blob/main/docs/decisions/${name}`,
      };
    });
}
