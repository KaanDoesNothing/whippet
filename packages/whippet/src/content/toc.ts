/**
 * A nested table of contents from the flat `headings` list a compiled Markdown file exports.
 */
import type { MarkdownHeading } from "../compiler/markdown";

/**
 * One table-of-contents entry with the headings nested below it.
 *
 * @example
 * ```ts
 * const toc: TocItem[] = tableOfContents(entry.headings);
 * toc[0]?.children.map((child) => child.text);
 * ```
 */
export interface TocItem {
  readonly depth: number;
  readonly text: string;
  readonly id: string;
  readonly children: readonly TocItem[];
}

interface MutableItem {
  readonly depth: number;
  readonly text: string;
  readonly id: string;
  readonly children: MutableItem[];
}

/**
 * Which heading levels to include.
 *
 * @example
 * ```ts
 * const toc = tableOfContents(entry.headings, { minDepth: 2, maxDepth: 3 } satisfies TocOptions);
 * ```
 */
export interface TocOptions {
  /** Defaults to 2, since the page title is usually the only `#` heading. */
  readonly minDepth?: number;
  /** Defaults to 3. */
  readonly maxDepth?: number;
}

/**
 * Nests headings by depth. A heading that skips a level, such as `####` right after `##`, nests under the
 * nearest shallower heading.
 *
 * @example
 * ```ts
 * tableOfContents([
 *   { depth: 2, text: "Install", id: "install" },
 *   { depth: 3, text: "Bun", id: "bun" },
 * ]); // [{ depth: 2, text: "Install", id: "install", children: [{ depth: 3, text: "Bun", id: "bun", children: [] }] }]
 * ```
 */
export function tableOfContents(headings: readonly MarkdownHeading[], options: TocOptions = {}): TocItem[] {
  const min = options.minDepth ?? 2;
  const max = options.maxDepth ?? 3;
  const root: MutableItem[] = [];
  const stack: MutableItem[] = [];
  for (const heading of headings) {
    if (heading.depth < min || heading.depth > max) continue;
    const item: MutableItem = { depth: heading.depth, text: heading.text, id: heading.id, children: [] };
    while (stack.length > 0 && (stack.at(-1)?.depth ?? 0) >= item.depth) stack.pop();
    const parent = stack.at(-1);
    if (parent === undefined) root.push(item);
    else parent.children.push(item);
    stack.push(item);
  }
  return root;
}
