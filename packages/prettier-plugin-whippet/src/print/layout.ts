/**
 * Turns entries into text: merges in comment lines, keeps at most one blank line where the author left one,
 * and indents with two spaces per level.
 */
import type { Comment } from "../comments";
import { blankLineBefore } from "../source";
import { indent, type Entry, type PrintContext } from "./context";

/** Index of the first entry, in source order, that starts after `offset`; `-1` when none does. */
function nextEntry(order: readonly Entry[], offset: number): number {
  let low = 0;
  let high = order.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((order[mid]?.start ?? 0) > offset) high = mid;
    else low = mid + 1;
  }
  return low < order.length ? low : -1;
}

/**
 * The level a comment is printed at: as written, but no deeper than one level under the line before it and no
 * shallower than the line it introduces. Comments are not part of the structure, so this never changes meaning.
 */
function commentLevel(comment: Comment, previous: Entry | undefined, next: Entry | undefined): number {
  const high = previous === undefined ? (next?.level ?? 0) : previous.level + 1;
  const low = next === undefined ? 0 : Math.min(next.level, high);
  return Math.min(Math.max(comment.level, low), high);
}

/**
 * Lays out entries and comments as the final text, ending with one line break.
 *
 * @example
 * ```ts
 * layout(ctx, [entry(0, 0, "p Hi")], []); // "p Hi\n"
 * ```
 */
export function layout(ctx: PrintContext, entries: readonly Entry[], comments: readonly Comment[]): string {
  // Entries come out in source order except where the printer fixes an order; comments attach by source order.
  const order = [...entries].sort((a, b) => a.start - b.start);
  const leading = new Map<Entry, Comment[]>();
  const trailing: Comment[] = [];
  for (const comment of comments) {
    const index = nextEntry(order, comment.start);
    const owner = order[index];
    if (index === -1 || owner === undefined) trailing.push(comment);
    else leading.set(owner, [...(leading.get(owner) ?? []), comment]);
  }

  const lines: string[] = [];
  let lastLevel = -1;
  const emit = (start: number, level: number, text: string): void => {
    if (lines.length > 0 && level <= lastLevel && blankLineBefore(ctx.source, start)) lines.push("");
    lines.push(text);
    lastLevel = level;
  };
  let previous: Entry | undefined;
  for (const item of entries) {
    for (const comment of leading.get(item) ?? []) {
      const level = commentLevel(comment, previous, item);
      emit(comment.start, level, indent(level) + comment.text);
    }
    emit(item.start, item.level, item.absolute ? item.text : indent(item.level) + item.text);
    previous = item;
  }
  for (const comment of trailing) {
    const level = commentLevel(comment, previous, undefined);
    emit(comment.start, level, indent(level) + comment.text);
  }
  return lines.length === 0 ? "" : `${lines.join("\n")}\n`;
}
