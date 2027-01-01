/**
 * File sections, in their required order: `@import`, `@props`, `@route`, `@server`, `@client`,
 * `@style`, then markup (decisions 0004 and 0005).
 */
import type {
  EventDeclaration,
  Fetch,
  Import,
  Load,
  PartsDeclaration,
  Prop,
  RouteSchema,
  RouteSection,
  State,
  StoreLine,
  StyleSection,
} from "../ast";
import { parseImport } from "../ts";
import { MARKUP_PHASE, eachLine } from "./block";
import { buildCode, codeAt, codeLineEnd, sourceOffset } from "./code";
import {
  consumeThrough,
  consumedEnd,
  levelOf,
  lineAt,
  peekLine,
  readIdentifier,
  report,
  skipSpaces,
  span,
  trimRange,
  type Context,
} from "./context";
import { parseClientDeclaration, parseRouteDeclaration, parseServerDeclaration } from "./declarations";
import type { DirectiveHead } from "./directives";
import { findTopLevel } from "./scan";
import { closest } from "./suggest";

const ORDER: Readonly<Record<string, number>> = { import: 0, props: 1, route: 2, server: 3, client: 4, style: 5 };
const NAMES = ["@import", "@props", "@route", "@server", "@client", "@style"];
const ORDER_HINT = "Sections go in this order: @import, @props, @route, @server, @client, @style, then markup.";
const STYLE_LANGS = ["css", "scss", "sass", "less"] as const;

/** True for directives that start a section rather than markup. */
export function isSection(name: string): boolean {
  return ORDER[name] !== undefined;
}

/** Parses a section directive and its block, checking the section order. */
export function parseSection(ctx: Context, index: number, level: number, head: DirectiveHead): void {
  const rank = ORDER[head.name] ?? 0;
  const keep = checkOrder(ctx, head, level, rank);
  ctx.cursor = index + 1;
  switch (head.name) {
    case "import": {
      const node = parseImportLine(ctx, head);
      if (node !== null && keep) ctx.sections.imports.push(node);
      rejectIndented(ctx, level, "`@import`");
      return;
    }
    case "props": {
      noArgument(ctx, head);
      const props: Prop[] = [];
      const events: EventDeclaration[] = [];
      const parts: PartsDeclaration[] = [];
      eachLine(ctx, level + 1, (line) => {
        if (/^on:[a-z]/.test(ctx.source.slice(lineAt(ctx, line).contentStart, lineAt(ctx, line).contentStart + 4))) {
          const event = parseEvent(ctx, line);
          if (event !== null && events.some((other) => other.name === event.name)) {
            report(
              ctx,
              "WHIP2008",
              event.nameSpan.start.offset,
              event.nameSpan.end.offset,
              `The event "${event.name}" is already declared.`,
              "Remove this line.",
            );
          } else if (event !== null) events.push(event);
          rejectIndented(ctx, level + 1, "An event");
          return;
        }
        if (/^children\s*:/.test(ctx.source.slice(lineAt(ctx, line).contentStart, lineAt(ctx, line).end))) {
          const declared = parseParts(ctx, line);
          if (declared !== null && parts.length > 0) {
            report(
              ctx,
              "WHIP2008",
              declared.span.start.offset,
              declared.span.end.offset,
              "A component has one `children:` line.",
              "List every part on one line, as in `children: TabsTrigger | TabsContent`.",
            );
          } else if (declared !== null) parts.push(declared);
          rejectIndented(ctx, level + 1, "A `children:` line");
          return;
        }
        const prop = parseProp(ctx, line);
        if (prop?.rest === true && props.some((other) => other.rest === true)) {
          report(
            ctx,
            "WHIP2008",
            prop.span.start.offset,
            prop.span.end.offset,
            "A component has one rest prop: it already collects every attribute that is not a prop.",
            "Remove this line.",
          );
        } else if (prop !== null) props.push(prop);
        rejectIndented(ctx, level + 1, "A prop");
      });
      if (keep) {
        const at = sectionSpan(ctx, head);
        const [declared] = parts;
        ctx.sections.props =
          declared === undefined
            ? { kind: "PropsSection", props, events, span: at }
            : { kind: "PropsSection", props, events, parts: declared, span: at };
      }
      return;
    }
    case "route": {
      noArgument(ctx, head);
      const route = parseRoute(ctx, level, head);
      if (keep) ctx.sections.route = route;
      return;
    }
    case "server": {
      noArgument(ctx, head);
      const declarations: NonNullable<ReturnType<typeof parseServerDeclaration>>[] = [];
      eachLine(ctx, level + 1, (line) => {
        const declaration = parseServerDeclaration(ctx, line);
        if (declaration !== null) declarations.push(declaration);
      });
      if (keep) ctx.sections.server = { kind: "ServerSection", declarations, span: sectionSpan(ctx, head) };
      return;
    }
    case "client": {
      noArgument(ctx, head);
      const states: State[] = [];
      const stores: StoreLine[] = [];
      const fetches: Fetch[] = [];
      eachLine(ctx, level + 1, (line) => {
        const declaration = parseClientDeclaration(ctx, line);
        if (declaration?.kind === "State") states.push(declaration);
        else if (declaration?.kind === "Fetch") fetches.push(declaration);
        else if (declaration !== null) stores.push(declaration);
      });
      if (keep) {
        ctx.sections.client = { kind: "ClientSection", states, stores, fetches, span: sectionSpan(ctx, head) };
      }
      return;
    }
    default: {
      const style = parseStyle(ctx, index, head);
      if (keep) ctx.sections.style = style;
    }
  }
}

/** The lines of `@route`. `params` and `query` may each appear once, anywhere; loads keep their order. */
function parseRoute(ctx: Context, level: number, head: DirectiveHead): RouteSection {
  const schemas: { params: RouteSchema | null; query: RouteSchema | null } = { params: null, query: null };
  const loads: Load[] = [];
  eachLine(ctx, level + 1, (line) => {
    const declaration = parseRouteDeclaration(ctx, line);
    if (declaration === null) return;
    if (declaration.kind === "Load") {
      loads.push(declaration);
    } else if (schemas[declaration.name] === null) {
      schemas[declaration.name] = declaration;
    } else {
      const { start, end } = declaration.span;
      report(
        ctx,
        "WHIP2008",
        start.offset,
        end.offset,
        `\`@route\` has only one \`${declaration.name}\` schema.`,
        `Merge both into one \`${declaration.name}: t.Object({ ... })\`.`,
      );
    }
  });
  return { kind: "RouteSection", ...schemas, loads, span: sectionSpan(ctx, head) };
}

function sectionSpan(ctx: Context, head: DirectiveHead): ReturnType<typeof span> {
  return span(ctx, head.start, Math.max(head.lineEnd, consumedEnd(ctx)));
}

/** Reports misplaced or repeated sections. Returns whether the section should be kept. */
function checkOrder(ctx: Context, head: DirectiveHead, level: number, rank: number): boolean {
  const name = `@${head.name}`;
  if (level > 0) {
    report(
      ctx,
      "WHIP2002",
      head.start,
      head.nameEnd,
      `\`${name}\` is a section and belongs at the top level of the file.`,
      `Remove the indentation and move it to the top. ${ORDER_HINT}`,
    );
    return false;
  }
  if (rank > 0 && ctx.phase === rank) {
    report(
      ctx,
      "WHIP2002",
      head.start,
      head.nameEnd,
      `A file has only one \`${name}\` section.`,
      `Merge the two \`${name}\` sections.`,
    );
    return false;
  }
  if (ctx.phase > rank) {
    const after = ctx.phase >= MARKUP_PHASE ? "the markup" : `\`${NAMES[ctx.phase] ?? ""}\``;
    report(ctx, "WHIP2002", head.start, head.nameEnd, `\`${name}\` must come before ${after}.`, ORDER_HINT);
    return ctx.phase < MARKUP_PHASE && isEmptySlot(ctx, head.name);
  }
  ctx.phase = rank;
  return true;
}

function isEmptySlot(ctx: Context, name: string): boolean {
  const { sections } = ctx;
  if (name === "import") return true;
  if (name === "props") return sections.props === null;
  if (name === "route") return sections.route === null;
  if (name === "server") return sections.server === null;
  if (name === "client") return sections.client === null;
  return name === "style" && sections.style === null;
}

function noArgument(ctx: Context, head: DirectiveHead): void {
  const [s, e] = trimRange(ctx.source, head.argStart, head.lineEnd);
  if (s < e) {
    report(
      ctx,
      "WHIP2011",
      s,
      e,
      `\`@${head.name}\` takes no argument.`,
      `Put its contents on the lines below, indented.`,
    );
  }
}

/** Reports and skips lines indented under a line that takes none. They are not markup, so not parsed. */
function rejectIndented(ctx: Context, level: number, what: string): void {
  const index = peekLine(ctx);
  if (index === -1 || levelOf(ctx, index) <= level) return;
  const line = lineAt(ctx, index);
  // A forgotten `@server` or `@client` line leaves its `state` and `load` lines indented under whatever came
  // before, most often the imports (decision 0875).
  const word = /^[a-z]+/.exec(ctx.source.slice(line.contentStart, line.end))?.[0] ?? "";
  const section = SECTION_WORDS.has(word);
  report(
    ctx,
    "WHIP1003",
    line.start,
    line.contentStart,
    `${what} cannot have indented lines.`,
    section
      ? `\`${word}\` lines belong to a section: put \`@server\` (or \`@client\`) on its own line above them.`
      : "Remove the indentation.",
  );
  skipIndented(ctx, index - 1, level * 2);
}

/** The first words of lines inside `@server` and `@client`. */
const SECTION_WORDS = new Set(["state", "load", "action", "guard", "listen", "refresh", "store", "fetch"]);

/** Consumes every line indented under line `index`. */
function skipIndented(ctx: Context, index: number, width?: number): number {
  const base = width ?? lineAt(ctx, index).indentWidth;
  let last = index;
  for (let k = index + 1; k < ctx.lines.length; k++) {
    const line = lineAt(ctx, k);
    if (line.blank) continue;
    if (line.indentWidth <= base) break;
    last = k;
  }
  ctx.cursor = last + 1;
  return last;
}

function parseImportLine(ctx: Context, head: DirectiveHead): Import | null {
  const start = head.start + 1;
  const { end, closed } = codeLineEnd(ctx, start);
  consumeThrough(ctx, end);
  const [, e] = trimRange(ctx.source, start, end);
  const statement = buildCode(ctx, start, e);
  if (!closed) return null;
  const { info, problems } = parseImport(statement.code);
  for (const problem of problems) {
    report(
      ctx,
      "WHIP2009",
      sourceOffset(statement, problem.start),
      sourceOffset(statement, Math.max(problem.start, problem.end)),
      `This import is not valid: ${problem.message.replace(/\.?$/, ".")}`,
      'Use standard ES import syntax, as in `@import { date } from "../format"`.',
    );
  }
  if (info === null) return null;
  return { kind: "Import", statement, source: info.source, typeOnly: info.typeOnly, span: span(ctx, head.start, e) };
}

/** `name: Type` or `name: Type = default`. */
function parseProp(ctx: Context, index: number): Prop | null {
  const { source } = ctx;
  const line = lineAt(ctx, index);
  const { end } = codeLineEnd(ctx, line.contentStart);
  consumeThrough(ctx, end);
  if (source.startsWith("...", line.contentStart)) return parseRestProp(ctx, line.contentStart, end);
  const nameEnd = readIdentifier(source, line.contentStart);
  const name = source.slice(line.contentStart, nameEnd);
  const colon = skipSpaces(source, nameEnd, end);
  if (name === "" || source[colon] !== ":") {
    const optional = name !== "" && source[colon] === "?";
    report(
      ctx,
      "WHIP2008",
      line.contentStart,
      optional ? colon + 1 : trimRange(source, line.contentStart, end)[1],
      optional ? "Props are made optional with a default value, not `?`." : "Expected a prop as `name: Type`.",
      optional ? `Write \`${name}: Type | null = null\`.` : "Write `title: string` or `count: number = 0`.",
    );
    return null;
  }
  const equals = findTopLevel(
    source,
    colon + 1,
    end,
    (i) =>
      source[i] === "=" &&
      source[i + 1] !== "=" &&
      source[i + 1] !== ">" &&
      source[i - 1] !== "=" &&
      source[i - 1] !== "!",
  );
  const typeEnd = equals === -1 ? end : equals;
  const type = codeAt(ctx, colon + 1, typeEnd, "type");
  const defaultValue = equals === -1 ? null : codeAt(ctx, equals + 1, end, "expression");
  const stop = defaultValue?.span.end.offset ?? type.span.end.offset;
  return { kind: "Prop", name, type, defaultValue, span: span(ctx, line.contentStart, stop) };
}

const EVENT_NAME = /^[a-z][\w-]*$/;

/** `on:name: Type`: an event the component sends (decision 0671). It has no default value. */
function parseEvent(ctx: Context, index: number): EventDeclaration | null {
  const { source } = ctx;
  const line = lineAt(ctx, index);
  const { end } = codeLineEnd(ctx, line.contentStart);
  consumeThrough(ctx, end);
  const nameStart = line.contentStart + 3;
  let nameEnd = nameStart;
  while (nameEnd < end && /[\w-]/.test(source[nameEnd] ?? "")) nameEnd++;
  const name = source.slice(nameStart, nameEnd);
  const colon = skipSpaces(source, nameEnd, end);
  const equals =
    source[colon] === ":"
      ? findTopLevel(
          source,
          colon + 1,
          end,
          (i) => source[i] === "=" && source[i + 1] !== ">" && source[i + 1] !== "=" && source[i - 1] !== "=",
        )
      : -1;
  if (
    !EVENT_NAME.test(name) ||
    source[colon] !== ":" ||
    equals !== -1 ||
    trimRange(source, colon + 1, end)[0] === trimRange(source, colon + 1, end)[1]
  ) {
    report(
      ctx,
      "WHIP2008",
      line.contentStart,
      trimRange(source, line.contentStart, end)[1],
      "Expected an event as `on:name: DetailType`, with a lower-case name and no default.",
      "Write `on:valuechange: string`, or `on:close: null` for an event without a detail.",
    );
    return null;
  }
  const type = codeAt(ctx, colon + 1, end, "type");
  return {
    kind: "Event",
    name,
    nameSpan: span(ctx, nameStart, nameEnd),
    type,
    span: span(ctx, line.contentStart, type.span.end.offset),
  };
}

const PART_NAME = /^[A-Z][A-Za-z0-9_]*$/;

/** `children: A | B`: the components the content is made of (decision 0690). */
function parseParts(ctx: Context, index: number): PartsDeclaration | null {
  const { source } = ctx;
  const line = lineAt(ctx, index);
  const { end } = codeLineEnd(ctx, line.contentStart);
  consumeThrough(ctx, end);
  const colon = source.indexOf(":", line.contentStart);
  const components: { name: string; span: ReturnType<typeof span> }[] = [];
  let at = colon + 1;
  let valid = true;
  while (at <= end) {
    const bar = source.indexOf("|", at);
    const stop = bar === -1 || bar > end ? end : bar;
    const [s, e] = trimRange(source, at, stop);
    const name = source.slice(s, e);
    if (!PART_NAME.test(name)) valid = false;
    else components.push({ name, span: span(ctx, s, e) });
    at = stop + 1;
  }
  const [, lineEnd] = trimRange(source, line.contentStart, end);
  if (!valid || components.length === 0) {
    report(
      ctx,
      "WHIP2008",
      line.contentStart,
      lineEnd,
      "`children:` lists the components the content is made of: component names joined by `|`, without a default.",
      "Write `children: TabsTrigger | TabsContent`, with each component imported from its .whip file.",
    );
    return null;
  }
  return { kind: "Parts", components, span: span(ctx, line.contentStart, lineEnd) };
}

/** The type every rest prop has: the attributes are whatever the caller wrote (decision 0652). */
export const REST_PROP_TYPE = "Readonly<Record<string, unknown>>";

/** `...attrs`: the attributes of a call that are not declared props (decision 0652). */
function parseRestProp(ctx: Context, start: number, end: number): Prop | null {
  const { source } = ctx;
  const nameStart = start + 3;
  const nameEnd = readIdentifier(source, nameStart);
  const name = source.slice(nameStart, nameEnd);
  const rest = trimRange(source, nameEnd, end);
  if (name === "" || rest[0] !== rest[1]) {
    report(
      ctx,
      "WHIP2008",
      start,
      trimRange(source, start, end)[1],
      "A rest prop is a name alone, as in `...attrs`: its type is always the attributes the caller wrote.",
      "Write `...attrs` and spread it on an element with `{...attrs}`.",
    );
    return null;
  }
  const at = span(ctx, nameStart, nameEnd);
  const type = { kind: "Code", code: REST_PROP_TYPE, span: at, lineStarts: [nameStart] } as const;
  return { kind: "Prop", name, type, defaultValue: null, span: span(ctx, start, nameEnd), rest: true };
}

/** `@style [css|scss|sass|less] [global]` followed by the stylesheet, taken verbatim. */
function parseStyle(ctx: Context, index: number, head: DirectiveHead): StyleSection {
  const { source } = ctx;
  let lang: StyleSection["lang"] = "css";
  let global = false;
  let seenLang = false;
  for (const match of source.slice(head.argStart, head.lineEnd).matchAll(/\S+/g)) {
    const word = match[0];
    const at = head.argStart + match.index;
    const known = STYLE_LANGS.find((candidate) => candidate === word);
    if (known !== undefined && !seenLang && !global) {
      lang = known;
      seenLang = true;
    } else if (known !== undefined) {
      report(
        ctx,
        "WHIP2011",
        at,
        at + word.length,
        global ? "Write the language before `global`." : "`@style` takes one language.",
        `Write \`@style ${word}${global ? " global" : ""}\`.`,
      );
    } else if (word === "global" && !global) {
      global = true;
    } else if (word === "scoped") {
      report(
        ctx,
        "WHIP2008",
        at,
        at + word.length,
        "`scoped` is not a `@style` option.",
        "Styles are scoped by default; remove `scoped`.",
      );
    } else {
      const guess = closest(word, [...STYLE_LANGS, "global"]);
      report(
        ctx,
        "WHIP2011",
        at,
        at + word.length,
        word === "global" ? "`global` is written twice." : `Unknown \`@style\` option \`${word}\`.`,
        guess !== null && word !== "global"
          ? `Did you mean \`${guess}\`?`
          : "Write `@style`, `@style scss` or `@style scss global`.",
      );
    }
  }
  const header = lineAt(ctx, index);
  const last = skipIndented(ctx, index);
  // The body is the stylesheet, verbatim: braces and `//` belong to CSS, and Sass needs its indentation.
  let first = index + 1;
  while (first < last && lineAt(ctx, first).blank) first++;
  const body =
    last === index
      ? buildCode(ctx, header.end, header.end)
      : buildCode(ctx, lineAt(ctx, first).start, lineAt(ctx, last).end, true);
  return { kind: "StyleSection", lang, scoped: !global, source: body, span: span(ctx, head.start, consumedEnd(ctx)) };
}
