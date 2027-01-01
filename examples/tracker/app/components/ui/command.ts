/**
 * The groups of the port's Command (decisions 0675 and 0691): given as `groups`, or written as CommandGroup,
 * CommandItem and CommandSeparator parts (decision 0690), which {@link commandGroups} turns into the same list.
 * Adapted from shadcn/ui's command parts (MIT licence, see ./LICENSE.md).
 */
import type { Content, Part } from "whippet-lang";

type Attrs = Readonly<Record<string, unknown>>;

/** One item of a group. Written as a part, it has `content` in place of `label`, which then holds its text. */
export interface CommandEntry {
  readonly value: string;
  readonly label: string;
  readonly keywords?: string;
  readonly shortcut?: string;
  readonly href?: string;
  readonly disabled?: boolean;
  readonly content?: Content | null;
  readonly attrs?: Attrs;
}

/** A group of items under a heading; `separated` draws a line before it. */
export interface CommandGroupEntry {
  readonly heading: string;
  readonly items: readonly CommandEntry[];
  readonly separated?: boolean;
}

type CommandPart = Part<string, Attrs>;

function isPart(value: unknown): value is CommandPart {
  return typeof value === "object" && value !== null && "name" in value && "props" in value && "attrs" in value;
}

function text(props: Attrs, key: string): string | undefined {
  const value = props[key];
  return typeof value === "string" && value !== "" ? value : undefined;
}

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" };

/**
 * The text of rendered content, which the search matches as cmdk matches an item's text: tags removed, the
 * entities the escaping writes read back, spaces joined.
 *
 * @example
 * ```ts
 * await contentText(async () => "<b>Calendar</b> &amp; dates"); // "Calendar & dates"
 * ```
 */
export async function contentText(content: Content | null): Promise<string> {
  if (content === null) return "";
  const html = await content();
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&(amp|lt|gt|quot|#39);/g, (_, name: string) => ENTITIES[name] ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

async function entry(part: CommandPart): Promise<CommandEntry> {
  const label = await contentText(part.content);
  const { props } = part;
  const keywords = text(props, "keywords");
  const shortcut = text(props, "shortcut");
  const href = text(props, "href");
  return {
    value: text(props, "value") ?? label,
    label,
    ...(keywords === undefined ? {} : { keywords }),
    ...(shortcut === undefined ? {} : { shortcut }),
    ...(href === undefined ? {} : { href }),
    disabled: props.disabled === true,
    content: part.content,
    attrs: part.attrs,
  };
}

/**
 * The groups of a Command written as parts, after the ones given as `groups`. Items outside a group form a group
 * without a heading; a CommandSeparator draws a line before the next group.
 *
 * @example
 * ```ts
 * // In Command.whip, whose `children:` line lists the parts:
 * @let all = await commandGroups(children, groups)
 * ```
 */
export async function commandGroups(
  parts: readonly unknown[],
  groups: readonly CommandGroupEntry[] = [],
): Promise<CommandGroupEntry[]> {
  const found: CommandGroupEntry[] = [...groups];
  let loose: CommandEntry[] | null = null;
  let separated = false;
  for (const part of parts.filter(isPart)) {
    if (part.name === "CommandSeparator") {
      separated = true;
      loose = null;
    } else if (part.name === "CommandGroup") {
      const items = await Promise.all(part.children.filter(isPart).map(entry));
      found.push({ heading: text(part.props, "heading") ?? "", items, separated });
      separated = false;
      loose = null;
    } else {
      if (loose === null) {
        loose = [];
        found.push({ heading: "", items: loose, separated });
        separated = false;
      }
      loose.push(await entry(part));
    }
  }
  return found;
}
