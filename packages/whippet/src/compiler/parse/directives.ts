/**
 * Markup directives: `@if/@else`, `@for/@empty`, `@await/@pending/@catch`, `@match/@case/@default`, `@let`, `@html`, `@children`,
 * `@slot`, `@render`, `@doctype`, `@whippetHead` and `@component`. Section directives are passed on
 * to `sections.ts`.
 */
import type { Await, Code, For, If, IfBranch, Let, LocalComponent, Match, MatchCase, MarkupNode, Slot } from "../ast";
import { findTopLevel, isSpacedWord, matchBracket } from "./scan";
import { markMarkup, parseBlock, parseNode, rejectChildren } from "./block";
import { codeAt, codeLineEnd, reportUnclosed } from "./code";
import {
  consumeThrough,
  consumedEnd,
  lineAt,
  lineEndAt,
  levelOf,
  peekLine,
  readIdentifier,
  report,
  skipSpaces,
  span,
  trimRange,
  type Context,
} from "./context";
import { parseMarkdownBlock } from "./markdown";
import { isSection, parseSection } from "./sections";
import { closest } from "./suggest";

const MARKUP_DIRECTIVES = [
  "if",
  "else",
  "for",
  "empty",
  "await",
  "pending",
  "catch",
  "match",
  "case",
  "default",
  "let",
  "html",
  "children",
  "slot",
  "render",
  "doctype",
  "whippetHead",
  "component",
  "markdown",
];

const BRANCH_PARENT: Readonly<Record<string, string>> = {
  else: "`@if`",
  empty: "`@for`",
  pending: "`@await`",
  catch: "`@await`",
  case: "`@match`",
  default: "`@match`",
  slot: "a component call",
};

/** A directive's name and the range of its argument on the first line. */
export interface DirectiveHead {
  readonly name: string;
  readonly start: number;
  readonly nameEnd: number;
  /** Start of the argument, after the spaces following the name. */
  readonly argStart: number;
  readonly lineEnd: number;
}

/** Reads `@name` at the start of line `index`. */
export function readDirective(ctx: Context, index: number): DirectiveHead {
  const { source } = ctx;
  const line = lineAt(ctx, index);
  const start = line.contentStart;
  let nameEnd = start + 1;
  while (/[A-Za-z]/.test(source[nameEnd] ?? "")) nameEnd++;
  const name = source.slice(start + 1, nameEnd);
  let argStart = skipSpaces(source, nameEnd, line.end);
  if (argStart === nameEnd && argStart < line.end) {
    report(
      ctx,
      "WHIP2011",
      nameEnd,
      nameEnd + 1,
      `Expected a space after \`@${name}\`.`,
      `Write \`@${name} ${source.slice(nameEnd, line.end)}\`.`,
    );
    argStart = nameEnd;
  }
  return { name, start, nameEnd, argStart, lineEnd: line.end };
}

/** Parses the directive on line `index`. */
export function parseDirective(ctx: Context, index: number, level: number): MarkupNode | null {
  const head = readDirective(ctx, index);
  if (isSection(head.name)) {
    parseSection(ctx, index, level, head);
    return null;
  }
  markMarkup(ctx, level);
  ctx.cursor = index + 1;
  const where = (): ReturnType<typeof span> => span(ctx, head.start, consumedEnd(ctx));
  switch (head.name) {
    case "if":
      return parseIf(ctx, head, level);
    case "for":
      return parseFor(ctx, head, level);
    case "await":
      return parseAwait(ctx, head, level);
    case "match":
      return parseMatch(ctx, head, level);
    case "let":
      return parseLet(ctx, head, level);
    case "markdown":
      return parseMarkdownBlock(ctx, head, level);
    case "html": {
      const expression = requiredCode(ctx, head, "an expression", "@html value");
      rejectChildren(ctx, level, "`@html`");
      return { kind: "RawHtml", expression, span: where() };
    }
    case "children": {
      // `@children part.content` renders content held in a value (decision 0690).
      const [s, e] = trimRange(ctx.source, head.argStart, head.lineEnd);
      if (s === e) {
        rejectChildren(ctx, level, "`@children`");
        return { kind: "Children", span: where() };
      }
      const expression = requiredCode(ctx, head, "an expression", "children part.content");
      rejectChildren(ctx, level, "`@children`");
      return { kind: "Children", expression, span: where() };
    }
    case "doctype":
    case "whippetHead": {
      noArgument(ctx, head);
      rejectChildren(ctx, level, `\`@${head.name}\``);
      const kind = head.name === "doctype" ? "Doctype" : "WhippetHead";
      return { kind, span: where() };
    }
    case "render": {
      const name = requiredName(ctx, head, "@render header");
      rejectChildren(ctx, level, "`@render`");
      return { kind: "Render", name, span: where() };
    }
    case "component":
      return parseLocalComponent(ctx, head, level);
    default: {
      const parent = BRANCH_PARENT[head.name];
      if (parent !== undefined) {
        report(
          ctx,
          "WHIP2007",
          head.start,
          head.nameEnd,
          `\`@${head.name}\` must follow ${parent}.`,
          head.name === "slot"
            ? "Indent `@slot` directly under a component call such as `Card(...)`."
            : `Put it right after ${parent}, at the same indentation.`,
        );
      } else {
        const guess = closest(head.name, [...MARKUP_DIRECTIVES, "import", "props", "route", "server", "client"]);
        report(
          ctx,
          "WHIP2001",
          head.start,
          head.nameEnd,
          `Unknown directive \`@${head.name}\`.`,
          guess === null ? "For text that starts with `@`, use a text line: `| @…`." : `Did you mean \`@${guess}\`?`,
        );
      }
      consumeThrough(ctx, head.lineEnd);
      parseBlock(ctx, level + 1);
      return null;
    }
  }
}

/** The argument of a directive as code, continuing over lines while brackets are open. */
function requiredCode(ctx: Context, head: DirectiveHead, what: string, example: string): Code {
  const { end } = codeLineEnd(ctx, head.argStart);
  consumeThrough(ctx, end);
  if (trimRange(ctx.source, head.argStart, end)[0] === trimRange(ctx.source, head.argStart, end)[1]) {
    report(ctx, "WHIP2010", head.start, head.nameEnd, `\`@${head.name}\` needs ${what}.`, `Write \`@${example}\`.`);
    return codeAt(ctx, head.argStart, head.argStart, "expression", false);
  }
  return codeAt(ctx, head.argStart, end, "expression");
}

function noArgument(ctx: Context, head: DirectiveHead): void {
  const [s, e] = trimRange(ctx.source, head.argStart, head.lineEnd);
  if (s < e) {
    report(ctx, "WHIP2011", s, e, `\`@${head.name}\` takes no argument.`, `Write \`@${head.name}\` on its own.`);
  }
}

function requiredName(ctx: Context, head: DirectiveHead, example: string): string {
  const { source } = ctx;
  const end = readIdentifier(source, head.argStart);
  const name = source.slice(head.argStart, end);
  const [restStart, restEnd] = trimRange(source, end, head.lineEnd);
  if (name === "") {
    report(
      ctx,
      "WHIP2010",
      head.start,
      Math.max(head.nameEnd, restEnd),
      `\`@${head.name}\` needs a name.`,
      `Write \`${example.replace(" header", " name")}\`, as in \`@${head.name} footer\`.`,
    );
  } else if (restStart < restEnd) {
    report(ctx, "WHIP2011", restStart, restEnd, `Unexpected text after \`@${head.name} ${name}\`.`, "Remove it.");
  }
  return name;
}

/** Parses the children of a branch and whether the next line continues the chain with `@word`. */
function nextBranch(ctx: Context, level: number, word: string): number {
  const index = peekLine(ctx);
  if (index === -1 || levelOf(ctx, index) !== level) return -1;
  const line = lineAt(ctx, index);
  const text = ctx.source.slice(line.contentStart, line.end);
  return new RegExp(`^@${word}(?![A-Za-z])`).test(text) ? index : -1;
}

/**
 * The indented content of a control-flow branch. An empty branch is almost always a forgotten indent,
 * so it is an error (decision 0007); comments do not count as content.
 */
function branchBody(ctx: Context, level: number, head: DirectiveHead): MarkupNode[] {
  const index = peekLine(ctx);
  if (index === -1 || levelOf(ctx, index) <= level) {
    report(
      ctx,
      "WHIP2010",
      head.start,
      head.lineEnd,
      `This \`@${head.name}\` branch has no content.`,
      `Indent content under \`@${head.name}\`, or remove the branch.`,
    );
    return [];
  }
  return parseBlock(ctx, level + 1);
}

function parseIf(ctx: Context, head: DirectiveHead, level: number): If {
  const branches: IfBranch[] = [];
  let test: Code | null = requiredCode(ctx, head, "a condition", "if condition");
  let branchStart = head.start;
  let branchHead = head;
  for (;;) {
    const children = branchBody(ctx, level, branchHead);
    branches.push({ test, children, span: span(ctx, branchStart, consumedEnd(ctx)) });
    if (test === null) break;
    const index = nextBranch(ctx, level, "else");
    if (index === -1) break;
    const elseHead = readDirective(ctx, index);
    ctx.cursor = index + 1;
    branchStart = elseHead.start;
    branchHead = elseHead;
    const rest = ctx.source.slice(elseHead.argStart, elseHead.lineEnd);
    if (/^if(?![\w$])/.test(rest)) {
      const argStart = skipSpaces(ctx.source, elseHead.argStart + 2, elseHead.lineEnd);
      branchHead = { ...elseHead, name: "else if", argStart };
      test = requiredCode(ctx, branchHead, "a condition", "else if condition");
    } else {
      noArgument(ctx, elseHead);
      test = null;
    }
  }
  return { kind: "If", branches, span: span(ctx, head.start, consumedEnd(ctx)) };
}

function parseFor(ctx: Context, head: DirectiveHead, level: number): For {
  const { end } = codeLineEnd(ctx, head.argStart);
  consumeThrough(ctx, end);
  const header = parseForHeader(ctx, head, end);
  const children = branchBody(ctx, level, head);
  let empty: MarkupNode[] | null = null;
  const index = nextBranch(ctx, level, "empty");
  if (index !== -1) {
    const emptyHead = readDirective(ctx, index);
    ctx.cursor = index + 1;
    noArgument(ctx, emptyHead);
    empty = branchBody(ctx, level, emptyHead);
  }
  return { kind: "For", ...header, children, empty, span: span(ctx, head.start, consumedEnd(ctx)) };
}

/**
 * `@await value [as name]` with optional `@pending` and `@catch [error]` branches, in that order (decision 0740).
 * Without `as`, the value must be a plain name, which the content then sees loaded.
 */
function parseAwait(ctx: Context, head: DirectiveHead, level: number): Await {
  const { source } = ctx;
  const example = "Write `@await posts`, or `@await page.posts as posts`.";
  const { end } = codeLineEnd(ctx, head.argStart);
  consumeThrough(ctx, end);
  const stop = trimRange(source, head.argStart, end)[1];
  // A word at the very end counts too, so `@await a as` is reported as missing its name.
  const asAt = findTopLevel(
    source,
    head.argStart,
    stop,
    (i) => isSpacedWord(source, i, "as") || (i + 2 === stop && isSpacedWord(`${source.slice(0, stop)} `, i, "as")),
  );
  const [valueStart, valueStop] = trimRange(source, head.argStart, asAt === -1 ? stop : asAt);
  let name = "";
  let nameStart = valueStart;
  if (valueStart === valueStop) {
    report(ctx, "WHIP2010", head.start, head.nameEnd, "`@await` needs a deferred value.", example);
  } else if (asAt === -1) {
    if (readIdentifier(source, valueStart) === valueStop) name = source.slice(valueStart, valueStop);
    else {
      report(ctx, "WHIP2006", valueStart, valueStop, "This `@await` needs a name for its loaded value.", example);
    }
  } else {
    nameStart = skipSpaces(source, asAt + 2, stop);
    const nameEnd = readIdentifier(source, nameStart);
    if (nameEnd === nameStart || nameEnd !== stop) {
      report(ctx, "WHIP2006", asAt, stop, "`as` must be followed by one plain name.", example);
    } else name = source.slice(nameStart, nameEnd);
  }
  const value = codeAt(ctx, valueStart, valueStop, "expression", valueStart !== valueStop);
  const nameSpan = span(ctx, nameStart, nameStart + name.length);
  const children = branchBody(ctx, level, head);
  let pending: MarkupNode[] | null = null;
  const pendingAt = nextBranch(ctx, level, "pending");
  if (pendingAt !== -1) {
    const pendingHead = readDirective(ctx, pendingAt);
    ctx.cursor = pendingAt + 1;
    noArgument(ctx, pendingHead);
    pending = branchBody(ctx, level, pendingHead);
  }
  let caught: Await["catch"] = null;
  const catchAt = nextBranch(ctx, level, "catch");
  if (catchAt !== -1) {
    const catchHead = readDirective(ctx, catchAt);
    ctx.cursor = catchAt + 1;
    const [argStart, argStop] = trimRange(source, catchHead.argStart, catchHead.lineEnd);
    const errorEnd = readIdentifier(source, argStart);
    if (argStart < argStop && errorEnd !== argStop) {
      report(ctx, "WHIP2011", argStart, argStop, "`@catch` takes one plain name.", "Write `@catch error`.");
    }
    const error = argStart < argStop && errorEnd === argStop ? source.slice(argStart, argStop) : null;
    caught = { error, children: branchBody(ctx, level, catchHead) };
  }
  return {
    kind: "Await",
    value,
    name,
    nameSpan,
    children,
    pending,
    catch: caught,
    span: span(ctx, head.start, consumedEnd(ctx)),
  };
}

const EMPTY_CODE_FOR = (ctx: Context, at: number): Code => codeAt(ctx, at, at, "expression", false);

function parseForHeader(
  ctx: Context,
  head: DirectiveHead,
  end: number,
): { item: Code; index: string | null; iterable: Code; key: Code | null } {
  const { source } = ctx;
  const example = "Write `@for item in items`, or `@for item, index in items key item.id`.";
  const stop = trimRange(source, head.argStart, end)[1];
  // A word at the very end counts too, so `@for x in` is reported as missing its list, not its `in`.
  const word = (i: number, w: string): boolean =>
    isSpacedWord(source, i, w) || (i + w.length === stop && isSpacedWord(`${source.slice(0, stop)} `, i, w));
  const inAt = findTopLevel(source, head.argStart, end, (i) => word(i, "in"));
  if (inAt === -1) {
    report(ctx, "WHIP2006", head.start, Math.max(head.nameEnd, end), "This `@for` has no `in`.", example);
    return { item: EMPTY_CODE_FOR(ctx, head.argStart), index: null, iterable: EMPTY_CODE_FOR(ctx, end), key: null };
  }
  const comma = findTopLevel(source, head.argStart, inAt, (i) => source[i] === ",");
  const itemEnd = comma === -1 ? inAt : comma;
  let index: string | null = null;
  if (comma !== -1) {
    const [s, e] = trimRange(source, comma + 1, inAt);
    if (s === e || readIdentifier(source, s) !== e) {
      report(ctx, "WHIP2006", comma, inAt, "The loop index must be a plain name.", example);
    } else index = source.slice(s, e);
  }
  const [itemStart, itemStop] = trimRange(source, head.argStart, itemEnd);
  if (itemStart === itemStop) {
    report(ctx, "WHIP2006", head.start, inAt + 2, "This `@for` has no loop variable before `in`.", example);
  }
  const item = codeAt(ctx, itemStart, itemStop, "pattern", itemStart !== itemStop);
  const keyAt = findTopLevel(source, inAt + 2, end, (i) => word(i, "key"));
  const iterableEnd = keyAt === -1 ? end : keyAt;
  const [iterStart, iterStop] = trimRange(source, inAt + 2, iterableEnd);
  if (iterStart === iterStop) {
    report(ctx, "WHIP2006", inAt, inAt + 2, "This `@for` has nothing to loop over after `in`.", example);
  }
  const iterable = codeAt(ctx, iterStart, iterStop, "expression", iterStart !== iterStop);
  let key: Code | null = null;
  if (keyAt !== -1) {
    const [keyStart, keyStop] = trimRange(source, keyAt + 3, end);
    if (keyStart === keyStop) {
      report(ctx, "WHIP2006", keyAt, keyAt + 3, "`key` needs an expression.", "Write `key item.id`.");
    }
    key = codeAt(ctx, keyStart, keyStop, "expression", keyStart !== keyStop);
  }
  return { item, index, iterable, key };
}

function parseMatch(ctx: Context, head: DirectiveHead, level: number): Match {
  const subject = requiredCode(ctx, head, "a value", "match value");
  const cases: MatchCase[] = [];
  let defaultCase: MarkupNode[] | null = null;
  for (;;) {
    const index = peekLine(ctx);
    if (index === -1 || levelOf(ctx, index) <= level) break;
    const line = lineAt(ctx, index);
    const isDirective = ctx.source[line.contentStart] === "@";
    const arm = isDirective ? readDirective(ctx, index) : null;
    const armLevel = levelOf(ctx, index);
    if (arm?.name === "case") {
      ctx.cursor = index + 1;
      const test = requiredCode(ctx, arm, "a value", 'case "value"');
      const children = branchBody(ctx, armLevel, arm);
      cases.push({ test, children, span: span(ctx, arm.start, consumedEnd(ctx)) });
    } else if (arm?.name === "default") {
      ctx.cursor = index + 1;
      noArgument(ctx, arm);
      if (defaultCase !== null) {
        report(ctx, "WHIP2011", arm.start, arm.nameEnd, "This `@match` already has a `@default`.", "Remove one.");
      }
      const children = branchBody(ctx, armLevel, arm);
      defaultCase ??= children;
    } else {
      report(
        ctx,
        "WHIP2011",
        line.contentStart,
        line.end,
        "Only `@case` and `@default` can appear directly inside `@match`.",
        "Put this line inside a `@case` or `@default` branch.",
      );
      ctx.cursor = index;
      parseNode(ctx, index, armLevel);
      if (ctx.cursor <= index) ctx.cursor = index + 1;
    }
  }
  if (cases.length === 0 && defaultCase === null) {
    report(ctx, "WHIP2010", head.start, head.nameEnd, "This `@match` has no branches.", 'Add `@case "value"` lines.');
  }
  return { kind: "Match", subject, cases, defaultCase, span: span(ctx, head.start, consumedEnd(ctx)) };
}

function parseLet(ctx: Context, head: DirectiveHead, level: number): Let {
  const { source } = ctx;
  const nameEnd = readIdentifier(source, head.argStart);
  const name = source.slice(head.argStart, nameEnd);
  const { end } = codeLineEnd(ctx, head.argStart);
  consumeThrough(ctx, end);
  const equals = skipSpaces(source, nameEnd, end);
  let value: Code;
  if (name === "" || source[equals] !== "=" || source[equals + 1] === "=") {
    report(
      ctx,
      "WHIP2008",
      head.start,
      Math.max(head.nameEnd, lineEndAt(ctx, head.start)),
      name === "" ? "`@let` needs a name." : `Expected \`=\` after \`@let ${name}\`.`,
      "Write `@let name = expression`.",
    );
    value = codeAt(ctx, end, end, "expression", false);
  } else value = codeAt(ctx, equals + 1, end, "expression");
  rejectChildren(ctx, level, "`@let`");
  return { kind: "Let", name, value, span: span(ctx, head.start, consumedEnd(ctx)) };
}

function parseLocalComponent(ctx: Context, head: DirectiveHead, level: number): LocalComponent {
  const { source } = ctx;
  const nameEnd = readIdentifier(source, head.argStart);
  const name = source.slice(head.argStart, nameEnd);
  if (!/^[A-Z]/.test(name)) {
    report(
      ctx,
      "WHIP2003",
      head.argStart,
      Math.max(nameEnd, head.argStart + 1),
      name === "" ? "`@component` needs a name." : `Component names start with a capital letter: \`${name}\`.`,
      "Write `@component Name(label: string)`.",
    );
  }
  let params: Code;
  let after = nameEnd;
  if (source[nameEnd] === "(") {
    const match = matchBracket(source, nameEnd, source.length);
    if (match.closed) {
      params = codeAt(ctx, nameEnd + 1, match.end - 1, "params", true);
      // An empty list is valid: `@component Divider()`.
      after = match.end;
    } else {
      reportUnclosed(ctx, match.openAt);
      after = lineEndAt(ctx, nameEnd);
      params = codeAt(ctx, nameEnd + 1, after, "params", false);
    }
  } else {
    report(
      ctx,
      "WHIP2008",
      head.start,
      Math.max(nameEnd, head.nameEnd),
      "`@component` needs a parameter list touching its name.",
      `Write \`@component ${name || "Name"}()\` or \`@component ${name || "Name"}(label: string)\`.`,
    );
    params = codeAt(ctx, nameEnd, nameEnd, "params", false);
  }
  const lineEnd = lineEndAt(ctx, Math.max(after - 1, head.start));
  const [s, e] = trimRange(source, after, lineEnd);
  if (s < e)
    report(
      ctx,
      "WHIP2011",
      s,
      e,
      "Unexpected text after the parameter list.",
      "Put content on the lines below, indented.",
    );
  consumeThrough(ctx, Math.max(after - 1, head.start));
  const children = parseBlock(ctx, level + 1);
  return { kind: "LocalComponent", name, params, children, span: span(ctx, head.start, consumedEnd(ctx)) };
}

/** `@slot name` directly inside a component call. */
export function parseSlot(ctx: Context, index: number, level: number): Slot {
  const head = readDirective(ctx, index);
  ctx.cursor = index + 1;
  const name = requiredName(ctx, head, "@slot header");
  const children = parseBlock(ctx, level + 1);
  return { kind: "Slot", name, children, span: span(ctx, head.start, consumedEnd(ctx)) };
}
