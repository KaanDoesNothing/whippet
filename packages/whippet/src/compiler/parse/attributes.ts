/**
 * Attribute lists: `(name="text {x}" title={t} {shorthand} {...spread} .cls={on} style:prop={v}
 * on:event.mod={code} bind:value={target} bare)`. Attributes are separated by whitespace, which may
 * include line breaks, so a list continues over lines until its parenthesis closes.
 */
import type { AttributeNode, Code, Template } from "../ast";
import { matchBracket, type BracketMatch } from "./scan";
import { codeAt, reportUnclosed } from "./code";
import { lineIndexAt } from "../lexer";
import { lineAt, lineEndAt, readIdentifier, report, span, trimRange, type Context } from "./context";
import { readTemplate } from "./template";

/** Parsed attributes and the offset just past the closing parenthesis. */
export interface AttributeList {
  readonly attributes: AttributeNode[];
  readonly end: number;
}

type Value = Template | Code | null;

const NAME_CHAR = /[\w\-:.$@]/;
const NAME_END = /[\s="'`{}(),]/;
const PLAIN_NAME = /^[A-Za-z_][\w\-:.]*$/;
const CLASS_NAME = /^-?[A-Za-z_][\w-]*$/;
const STYLE_NAME = /^(--)?[A-Za-z][\w-]*$|^--[\w-]+$/;
const TIMING = /^\d+m?s$/;

/**
 * Parses the attribute list whose `(` is at `open`.
 *
 * @example
 * ```ts
 * parseAttributes(ctx, source.indexOf("(")).attributes; // for `a(href="/x" .on={x})`: Attribute, ClassToggle
 * ```
 */
export function parseAttributes(ctx: Context, open: number): AttributeList {
  const { source } = ctx;
  const match = findListEnd(source, open);
  let close: number;
  let end: number;
  if (match.closed) {
    close = match.end - 1;
    end = match.end;
  } else {
    // Without its end, the list's contents cannot be told apart from what follows; one error is enough.
    reportUnclosed(ctx, match.openAt);
    return { attributes: [], end: lineEndAt(ctx, open) };
  }
  const attributes: AttributeNode[] = [];
  const reportedBefore = ctx.diagnostics.length;
  let i = open + 1;
  for (;;) {
    while (i < close && /\s/.test(source[i] ?? "")) i++;
    if (i >= close) break;
    const c = source[i] ?? "";
    if (source.startsWith("//", i)) {
      const lineBreak = source.indexOf("\n", i);
      i = lineBreak === -1 || lineBreak > close ? close : lineBreak;
    } else if (c === ",") {
      report(ctx, "WHIP2004", i, i + 1, "Attributes are separated by spaces, not commas.", "Remove the comma.");
      i++;
    } else if (c === "{") {
      i = braceAttribute(ctx, i, close, attributes);
    } else if (NAME_CHAR.test(c)) {
      i = namedAttribute(ctx, i, close, attributes);
    } else {
      const stop = skipToSpace(source, i, close);
      report(
        ctx,
        "WHIP2004",
        i,
        stop,
        `Unexpected \`${c}\` in the attribute list.`,
        'Write attributes as `name="text"`, `name={expression}` or a bare `name`.',
      );
      i = stop;
    }
  }
  blameOpenList(ctx, open, reportedBefore);
  return { attributes, end };
}

/**
 * A list may span lines, so a `(` left open by mistake swallows the next element (`p(class="a" {name}` then
 * `div(...)`), and the first error lands on that element instead (decision 0901). When a WHIP2004 of this list is on
 * a later line indented no deeper than the `(`'s own line, it names that `(` and points at it; the errors after it
 * in the same list only follow from it and are dropped. A deeper line is a deliberate continuation: its errors stay.
 */
function blameOpenList(ctx: Context, open: number, from: number): void {
  const openIndex = lineIndexAt(ctx.lines, open);
  const openLine = lineAt(ctx, openIndex);
  const openPosition = span(ctx, open, open + 1);
  let blamed = false;
  for (let k = from; k < ctx.diagnostics.length; k++) {
    const diagnostic = ctx.diagnostics[k];
    if (diagnostic?.code !== "WHIP2004") continue;
    const index = lineIndexAt(ctx.lines, diagnostic.span.start.offset);
    if (index === openIndex || lineAt(ctx, index).indentWidth > openLine.indentWidth) continue;
    if (blamed) {
      ctx.diagnostics.splice(k, 1);
      k--;
      continue;
    }
    blamed = true;
    ctx.diagnostics[k] = {
      code: "WHIP2004",
      severity: diagnostic.severity,
      message:
        `The \`(\` of line ${String(openPosition.start.line)} is still open, so line ${String(diagnostic.span.start.line)} ` +
        `was read as more attributes: ${diagnostic.message}`,
      span: openPosition,
      suggestion: `Close the list with \`)\` where its attributes end on line ${String(openPosition.start.line)}.`,
    };
  }
}

function skipSpacesTo(source: string, from: number, limit: number): number {
  let i = from;
  while (i < limit && (source[i] === " " || source[i] === "\t")) i++;
  return i;
}

/**
 * Finds the `)` that closes an attribute list. Quoted values are Whippet text, not TypeScript strings,
 * so `"{a ? ")" : "b"}"` must be read as text holding one expression (decision 0007).
 */
function findListEnd(source: string, open: number): BracketMatch {
  const limit = source.length;
  let i = open + 1;
  while (i < limit) {
    const c = source[i];
    if (c === ")") return { end: i + 1, closed: true, openAt: -1 };
    if (c === "{") {
      const match = matchBracket(source, i, limit);
      if (!match.closed) return match;
      i = match.end;
    } else if (c === '"' || c === "'") {
      const quoted = quotedEnd(source, i, limit);
      if (!quoted.closed) return quoted;
      i = quoted.end;
    } else if (c === "/" && source[i + 1] === "/") {
      const lineBreak = source.indexOf("\n", i);
      i = lineBreak === -1 ? limit : lineBreak;
    } else i++;
  }
  return { end: limit, closed: false, openAt: open };
}

/** Offset just past the quote closing the value that starts at `start`, or -1. */
function quotedEnd(source: string, start: number, limit: number): BracketMatch {
  const quote = source[start];
  let j = start + 1;
  while (j < limit) {
    const c = source[j];
    if (c === quote) return { end: j + 1, closed: true, openAt: -1 };
    if (c === "\\" && (source[j + 1] === "{" || source[j + 1] === "\\")) j += 2;
    else if (c === "{") {
      const match = matchBracket(source, j, limit);
      // Point at the brace, not at whatever inside it stayed open: the brace is what the author forgot.
      if (!match.closed) return { end: limit, closed: false, openAt: j };
      j = match.end;
    } else j++;
  }
  return { end: limit, closed: false, openAt: start };
}

function skipToSpace(source: string, from: number, limit: number): number {
  let i = from + 1;
  while (i < limit && !/\s/.test(source[i] ?? "")) i++;
  return i;
}

/** `{name}` shorthand or `{...spread}`. */
function braceAttribute(ctx: Context, start: number, close: number, out: AttributeNode[]): number {
  const { source } = ctx;
  const match = matchBracket(source, start, close);
  if (!match.closed) {
    reportUnclosed(ctx, match.openAt);
    return close;
  }
  const [s, e] = trimRange(source, start + 1, match.end - 1);
  const where = span(ctx, start, match.end);
  if (source.startsWith("...", s)) {
    out.push({ kind: "Spread", expression: codeAt(ctx, s + 3, e, "expression"), span: where });
  } else if (s < e && readIdentifier(source, s) === e) {
    const name = source.slice(s, e);
    out.push({ kind: "Attribute", name, value: codeAt(ctx, s, e, "expression"), span: where });
  } else {
    report(
      ctx,
      "WHIP2004",
      start,
      match.end,
      "Braces alone take a plain name (`{title}`) or a spread (`{...attrs}`).",
      "Give the value a name: `name={expression}`.",
    );
  }
  return checkSeparated(ctx, match.end, close);
}

/** Reports a missing space between two attributes such as `a="1"b="2"`. */
function checkSeparated(ctx: Context, at: number, close: number): number {
  const c = ctx.source[at];
  if (at < close && c !== undefined && c !== "," && !/\s/.test(c)) {
    report(ctx, "WHIP2004", at, at + 1, "Separate attributes with a space.", "Add a space before this attribute.");
  }
  return at;
}

function namedAttribute(ctx: Context, start: number, close: number, out: AttributeNode[]): number {
  const { source } = ctx;
  let i = start;
  // Read up to a delimiter, so one bad character gives one "invalid name" error instead of several.
  while (i < close && !NAME_END.test(source[i] ?? " ")) i++;
  const name = source.slice(start, i);
  let value: Value = null;
  const equals = skipSpacesTo(source, i, close);
  if (source[equals] === "=") {
    const valueStart = skipSpacesTo(source, equals + 1, close);
    if (equals > i || valueStart > equals + 1) {
      report(
        ctx,
        "WHIP2004",
        i,
        valueStart,
        "Spaces around `=` are not allowed in attributes.",
        `Write \`${name}=…\` without spaces.`,
      );
    }
    const read = readValue(ctx, name, start, valueStart, close);
    value = read.value;
    i = read.end;
  }
  const node = classify(ctx, name, value, start, i);
  if (node !== null) out.push(node);
  return checkSeparated(ctx, i, close);
}

function readValue(
  ctx: Context,
  name: string,
  start: number,
  at: number,
  close: number,
): { value: Value; end: number } {
  const { source } = ctx;
  const c = source[at];
  if (c === "{") {
    const match = matchBracket(source, at, close);
    if (!match.closed) {
      reportUnclosed(ctx, match.openAt);
      return { value: null, end: close };
    }
    const kind = name.startsWith("on:") ? "statements" : "expression";
    return { value: codeAt(ctx, at + 1, match.end - 1, kind), end: match.end };
  }
  if (c === '"' || c === "'") {
    const read = readTemplate(ctx, at + 1, close, c);
    return { value: read.template, end: read.end };
  }
  const end = at < close && !/\s/.test(c ?? "") ? skipToSpace(source, at, close) : at;
  const text = source.slice(at, end);
  report(
    ctx,
    "WHIP2004",
    start,
    end,
    text === "" ? `\`${name}=\` needs a value.` : `The value of \`${name}\` must be quoted or in braces.`,
    `Write \`${name}="${text}"\` for text or \`${name}={${text === "" ? "value" : text}}\` for an expression.`,
  );
  return { value: null, end };
}

function classify(ctx: Context, name: string, value: Value, start: number, end: number): AttributeNode | null {
  const where = span(ctx, start, end);
  const needCode = (example: string): Code | null => {
    if (value?.kind === "Code") return value;
    const problem = value === null ? "needs a value in braces" : "takes code in braces, not a quoted string";
    report(ctx, "WHIP2004", start, end, `\`${name}\` ${problem}.`, `Write \`${example}\`.`);
    return null;
  };

  if (name.startsWith(".")) {
    const className = name.slice(1);
    if (!CLASS_NAME.test(className)) return invalidName(ctx, name, start, "a class name such as `.active={on}`");
    const expression = needCode(`${name}={condition}`);
    return expression && { kind: "ClassToggle", className, expression, span: where };
  }
  if (name.startsWith("on:")) {
    const [event = "", ...rest] = name.slice(3).split(".");
    if (!/^[A-Za-z][\w-]*$/.test(event)) {
      return invalidName(ctx, name, start, "an event name such as `on:click={…}`");
    }
    const modifiers: string[] = [];
    for (const part of rest) {
      const last = modifiers[modifiers.length - 1];
      // `debounce.300ms` is one modifier with an argument, not two modifiers.
      if (TIMING.test(part) && last !== undefined) modifiers[modifiers.length - 1] = `${last}.${part}`;
      else if (/^[\w-]+$/.test(part)) modifiers.push(part);
      else return invalidName(ctx, name, start, "modifiers such as `on:click.prevent={…}`");
    }
    const handler = needCode(`${name}={…}`);
    return handler && { kind: "EventHandler", event, modifiers, handler, span: where };
  }
  if (name.startsWith("bind:")) {
    const property = name.slice(5);
    if (!/^[A-Za-z]\w*$/.test(property)) return invalidName(ctx, name, start, "`bind:value` or `bind:checked`");
    const target = needCode(`${name}={state}`);
    return target && { kind: "Binding", property, target, span: where };
  }
  if (name.startsWith("style:")) {
    const property = name.slice(6);
    if (!STYLE_NAME.test(property)) return invalidName(ctx, name, start, "a CSS property such as `style:height`");
    if (value === null) {
      report(ctx, "WHIP2004", start, end, `\`${name}\` needs a value.`, `Write \`${name}={value}\`.`);
      return null;
    }
    return { kind: "StyleProperty", property, value, span: where };
  }
  const motion = MOTION.exec(name);
  if (motion !== null) return motionAttribute(ctx, motion[1] ?? "", name, value, start, end);
  if (!PLAIN_NAME.test(name)) return invalidName(ctx, name, start, "letters, digits, `-`, `_`, `:` and `.`");
  return { kind: "Attribute", name, value, span: where };
}

/** `transition:`, `in:`, `out:` and `animate:` (decisions 0012 and 0350). */
const MOTION = /^(transition|in|out|animate):/;

/**
 * A transition or `animate:` attribute. Only its shape is checked here; whether the name exists and what the value
 * may be is analysis (WHIP3017 to WHIP3019), so a misspelled name gets a suggestion.
 */
function motionAttribute(
  ctx: Context,
  prefix: string,
  name: string,
  value: Value,
  start: number,
  end: number,
): AttributeNode | null {
  const what = name.slice(prefix.length + 1);
  if (!/^[A-Za-z][\w-]*$/.test(what)) {
    return invalidName(ctx, name, start, `a name after \`${prefix}:\`, as in \`${prefix}:fade\``);
  }
  const where = span(ctx, start, end);
  const nameSpan = span(ctx, start + prefix.length + 1, start + name.length);
  if (prefix === "animate") {
    if (value !== null && value.kind !== "Code") {
      report(
        ctx,
        "WHIP2004",
        start,
        end,
        `\`${name}\` takes options in braces.`,
        `Write \`${name}={{ duration: 200 }}\`.`,
      );
      return null;
    }
    return { kind: "Animate", name: what, nameSpan, options: value, span: where };
  }
  const direction = prefix === "transition" ? "both" : prefix === "in" ? "in" : "out";
  return { kind: "Transition", direction, name: what, nameSpan, value, span: where };
}

function invalidName(ctx: Context, name: string, start: number, expected: string): null {
  report(ctx, "WHIP2004", start, start + name.length, `\`${name}\` is not a valid attribute name.`, `Use ${expected}.`);
  return null;
}
