/**
 * Declarations inside `@server`, `@client` and `@route`: `guard`, `state`, `load`, `action`, and the route's
 * `params` and `query` schemas.
 */
import type {
  Action,
  ActionParam,
  Code,
  Fetch,
  Guard,
  Listen,
  Load,
  Refresh,
  RouteSchema,
  ServerDeclaration,
  State,
  StoreLine,
} from "../ast";
import { lineIndexAt } from "../lexer";
import { buildCode, codeAt, codeLineEnd, reportUnclosed, validateCode } from "./code";
import {
  consumeThrough,
  lineAt,
  lineEndAt,
  readIdentifier,
  report,
  skipSpaces,
  span,
  trimRange,
  type Context,
} from "./context";
import { findTopLevel, matchBracket } from "./scan";
import { closest } from "./suggest";

const SERVER_KEYWORDS = ["guard", "listen", "refresh", "state", "load", "action"];
const ROUTE_KEYWORDS = ["params", "query", "load"];

/** Parses one line of `@server`, with its continuation lines and action body. */
export function parseServerDeclaration(ctx: Context, index: number): ServerDeclaration | null {
  const line = lineAt(ctx, index);
  const keywordEnd = readIdentifier(ctx.source, line.contentStart);
  const keyword = ctx.source.slice(line.contentStart, keywordEnd);
  switch (keyword) {
    case "guard":
      return parseGuard(ctx, index, keywordEnd);
    case "listen":
      return parseListen(ctx, index, keywordEnd);
    case "refresh":
      return parseRefresh(ctx, index, keywordEnd);
    case "state":
      return parseState(ctx, index, keywordEnd);
    case "load":
      return parseLoad(ctx, index, keywordEnd);
    case "action":
      return parseAction(ctx, index, keywordEnd);
    default:
      unknownDeclaration(
        ctx,
        index,
        keywordEnd,
        SERVER_KEYWORDS,
        "`@server` holds `guard`, `listen`, `refresh`, `state`, `load` and `action`.",
      );
      return null;
  }
}

/** Parses one line of `@client`: `state`, `store name` for a shared store (decision 0009), or `fetch` (0500). */
export function parseClientDeclaration(ctx: Context, index: number): State | StoreLine | Fetch | null {
  const line = lineAt(ctx, index);
  const keywordEnd = readIdentifier(ctx.source, line.contentStart);
  const keyword = ctx.source.slice(line.contentStart, keywordEnd);
  if (keyword === "state") return parseState(ctx, index, keywordEnd);
  if (keyword === "store") return parseStore(ctx, index, keywordEnd);
  if (keyword === "fetch") return parseFetch(ctx, index, keywordEnd);
  unknownDeclaration(
    ctx,
    index,
    keywordEnd,
    ["state", "store", "fetch"],
    "`@client` holds `state`, `store` and `fetch`; move the rest to `@server`.",
  );
  return null;
}

/** `store name`: one imported name and nothing after it. */
function parseStore(ctx: Context, index: number, keywordEnd: number): StoreLine | null {
  const line = lineAt(ctx, index);
  const { end } = codeLineEnd(ctx, keywordEnd);
  skipDeeper(ctx, index, end);
  const named = nameAfter(ctx, keywordEnd, "store", "store cart");
  if (named === null) return null;
  const [name, nameEnd] = named;
  const [rest, restEnd] = trimRange(ctx.source, nameEnd, end);
  if (rest !== restEnd) {
    report(
      ctx,
      "WHIP2008",
      rest,
      restEnd,
      "A `store` line names one imported store and nothing else.",
      `Write \`store ${name}\`; the store itself is declared in a TypeScript module with \`store("${name}", initial)\`.`,
    );
    return null;
  }
  return {
    kind: "Store",
    name,
    nameSpan: span(ctx, nameEnd - name.length, nameEnd),
    span: span(ctx, line.contentStart, nameEnd),
  };
}

/** Parses one line of `@route`: `params: schema`, `query: schema` or `load name = expression`. */
export function parseRouteDeclaration(ctx: Context, index: number): RouteSchema | Load | null {
  const line = lineAt(ctx, index);
  const keywordEnd = readIdentifier(ctx.source, line.contentStart);
  const keyword = ctx.source.slice(line.contentStart, keywordEnd);
  if (keyword === "load") return parseLoad(ctx, index, keywordEnd);
  if (keyword === "params" || keyword === "query") return parseRouteSchema(ctx, index, keyword, keywordEnd);
  unknownDeclaration(
    ctx,
    index,
    keywordEnd,
    ROUTE_KEYWORDS,
    "`@route` holds `params: t.Object(...)`, `query: t.Object(...)` and `load name = expression`.",
  );
  return null;
}

/** `params: t.Object({ ... })` or `query: t.Object({ ... })`; the schema may continue until its brackets close. */
function parseRouteSchema(
  ctx: Context,
  index: number,
  name: RouteSchema["name"],
  keywordEnd: number,
): RouteSchema | null {
  const { source } = ctx;
  const line = lineAt(ctx, index);
  const { end } = codeLineEnd(ctx, keywordEnd);
  skipDeeper(ctx, index, end);
  const example = `Write \`${name}: t.Object({ ${name === "params" ? "id: t.Integer()" : "page: t.Optional(t.Integer())"} })\`.`;
  const colon = skipSpaces(source, keywordEnd, end);
  if (source[colon] !== ":") {
    report(ctx, "WHIP2008", line.contentStart, keywordEnd, `Expected \`:\` after \`${name}\`.`, example);
    return null;
  }
  const [s, e] = trimRange(source, colon + 1, end);
  if (s === e) {
    report(ctx, "WHIP2008", line.contentStart, colon + 1, `\`${name}\` needs a \`t\` schema.`, example);
    return null;
  }
  const schema = codeAt(ctx, s, e, "expression");
  return { kind: "RouteSchema", name, schema, span: span(ctx, line.contentStart, e) };
}

function unknownDeclaration(
  ctx: Context,
  index: number,
  keywordEnd: number,
  keywords: readonly string[],
  hint: string,
): void {
  const line = lineAt(ctx, index);
  const word = ctx.source.slice(line.contentStart, Math.max(keywordEnd, line.contentStart + 1));
  const guess = closest(word, keywords);
  report(
    ctx,
    "WHIP2008",
    line.contentStart,
    line.contentStart + word.length,
    `\`${word}\` is not a declaration here.`,
    guess !== null && guess !== word ? `Did you mean \`${guess}\`? ${hint}` : hint,
  );
  skipDeeper(ctx, index, codeLineEnd(ctx, line.contentStart).end, false);
}

/**
 * Consumes a line, its continuation and any lines indented under it. Indented lines are reported
 * unless the line was already reported as a whole.
 */
function skipDeeper(ctx: Context, index: number, end: number, reportExtra = true): void {
  const base = lineAt(ctx, index).indentWidth;
  consumeThrough(ctx, end);
  let reported = !reportExtra;
  while (ctx.cursor < ctx.lines.length) {
    const line = lineAt(ctx, ctx.cursor);
    if (!line.blank && line.indentWidth <= base) break;
    if (!line.blank && !reported) {
      reported = true;
      report(
        ctx,
        "WHIP1003",
        line.start,
        line.contentStart,
        "Only `action` can have indented lines in a section.",
        "Remove the indentation, or keep the declaration on one line until its brackets close.",
      );
    }
    ctx.cursor++;
  }
}

/** Reads the name after a keyword; reports and returns `null` when it is missing. */
function nameAfter(ctx: Context, keywordEnd: number, keyword: string, example: string): [string, number] | null {
  const start = skipSpaces(ctx.source, keywordEnd, lineEndAt(ctx, keywordEnd));
  const end = readIdentifier(ctx.source, start);
  if (end === start || start === keywordEnd) {
    report(
      ctx,
      "WHIP2008",
      keywordEnd - keyword.length,
      keywordEnd,
      `\`${keyword}\` needs a name.`,
      `Write \`${example}\`.`,
    );
    return null;
  }
  return [ctx.source.slice(start, end), end];
}

/** Offset of the first top-level `=` that is an assignment, not `==`, `=>`, `!=` or `<=`. */
function findEquals(ctx: Context, from: number, to: number): number {
  const s = ctx.source;
  return findTopLevel(
    s,
    from,
    to,
    (i) => s[i] === "=" && s[i + 1] !== "=" && s[i + 1] !== ">" && s[i - 1] !== "=" && s[i - 1] !== "!",
  );
}

function parseGuard(ctx: Context, index: number, keywordEnd: number): Guard {
  const line = lineAt(ctx, index);
  const { end } = codeLineEnd(ctx, keywordEnd);
  consumeThrough(ctx, end);
  const [s, e] = trimRange(ctx.source, keywordEnd, end);
  if (s === e) {
    report(
      ctx,
      "WHIP2008",
      line.contentStart,
      keywordEnd,
      "`guard` needs an expression.",
      "Write `guard requireUser(ctx)`.",
    );
  }
  const expression = codeAt(ctx, s, e, "expression", s !== e);
  skipDeeper(ctx, index, end);
  return { kind: "Guard", expression, span: span(ctx, line.contentStart, e) };
}

/** Seconds per unit of a `refresh every` interval; a bare number is seconds, as durations are in config. */
const INTERVAL_UNITS: Readonly<Record<string, number>> = { "": 1, s: 1, m: 60, h: 3600 };
/** One day: a longer interval is better served by a reload or a push. */
const MAX_INTERVAL = 86_400;

/**
 * `refresh every 30s` (decision 0535): a whole number of seconds (`30`, `30s`), minutes (`5m`) or hours (`1h`),
 * from one second to one day. Anything else is WHIP2008 with the fix.
 */
function parseRefresh(ctx: Context, index: number, keywordEnd: number): Refresh {
  const line = lineAt(ctx, index);
  const end = lineEndAt(ctx, line.contentStart);
  consumeThrough(ctx, end);
  const [s, e] = trimRange(ctx.source, keywordEnd, end);
  const text = ctx.source.slice(s, e);
  const example = "Write `refresh every 30s`, `refresh every 5m` or `refresh every 1h`.";
  const match = /^every\s+(\d+)(s|m|h)?$/.exec(text);
  let seconds = 0;
  if (match === null) {
    const rest = /^every\s/.test(text) ? text.slice(5).trim() : "";
    report(
      ctx,
      "WHIP2008",
      s === e ? line.contentStart : s,
      s === e ? keywordEnd : e,
      rest === "" ? "`refresh` needs `every` and an interval." : `\`${rest}\` is not an interval.`,
      example,
    );
  } else {
    seconds = Number(match[1]) * (INTERVAL_UNITS[match[2] ?? ""] ?? 1);
    if (seconds < 1 || seconds > MAX_INTERVAL) {
      report(
        ctx,
        "WHIP2008",
        s,
        e,
        seconds < 1
          ? "A refresh interval must be at least one second."
          : "A refresh interval can be at most one day (`24h`).",
        seconds < 1
          ? "For updates the moment they happen, use `listen` and `publish()` instead of a very short interval."
          : "For data that changes this rarely, a page load is enough; or use `listen` and `publish()`.",
      );
    }
  }
  skipDeeper(ctx, index, end);
  return { kind: "Refresh", seconds, span: span(ctx, line.contentStart, e) };
}

/** `listen topics` (decision 0420): one expression, like a guard. */
function parseListen(ctx: Context, index: number, keywordEnd: number): Listen {
  const line = lineAt(ctx, index);
  const { end } = codeLineEnd(ctx, keywordEnd);
  consumeThrough(ctx, end);
  const [s, e] = trimRange(ctx.source, keywordEnd, end);
  if (s === e) {
    report(
      ctx,
      "WHIP2008",
      line.contentStart,
      keywordEnd,
      "`listen` needs a topic.",
      'Write `listen "orders"`, or a list such as `listen ["orders", "stock"]`.',
    );
  }
  const expression = codeAt(ctx, s, e, "expression", s !== e);
  skipDeeper(ctx, index, end);
  return { kind: "Listen", expression, span: span(ctx, line.contentStart, e) };
}

function parseLoad(ctx: Context, index: number, keywordEnd: number): Load | null {
  const line = lineAt(ctx, index);
  const { end } = codeLineEnd(ctx, keywordEnd);
  skipDeeper(ctx, index, end);
  const named = nameAfter(ctx, keywordEnd, "load", "load items = listItems()");
  if (named === null) return null;
  const [name, nameEnd] = named;
  const equals = skipSpaces(ctx.source, nameEnd, end);
  if (ctx.source[equals] !== "=") {
    report(
      ctx,
      "WHIP2008",
      line.contentStart,
      nameEnd,
      `Expected \`=\` after \`load ${name}\`.`,
      `Write \`load ${name} = expression\`.`,
    );
    return null;
  }
  const expression = codeAt(ctx, equals + 1, end, "expression");
  return { kind: "Load", name, expression, span: span(ctx, line.contentStart, expression.span.end.offset) };
}

/** `state name = init`, `state name: Type = init` or `state name: t.Schema() = init`. */
export function parseState(ctx: Context, index: number, keywordEnd: number): State | null {
  const { source } = ctx;
  const line = lineAt(ctx, index);
  const { end } = codeLineEnd(ctx, keywordEnd);
  skipDeeper(ctx, index, end);
  const named = nameAfter(ctx, keywordEnd, "state", "state count = 0");
  if (named === null) return null;
  const [name, nameEnd] = named;
  const after = skipSpaces(source, nameEnd, end);
  const equals = findEquals(ctx, nameEnd, end);
  const example = `Write \`state ${name} = value\` or \`state ${name}: Type = value\`.`;
  if (source[after] !== ":" && source[after] !== "=") {
    report(
      ctx,
      "WHIP2008",
      after,
      Math.max(after + 1, nameEnd),
      `Expected \`:\` or \`=\` after \`state ${name}\`.`,
      example,
    );
    return null;
  }
  if (equals === -1) {
    report(
      ctx,
      "WHIP2008",
      line.contentStart,
      trimRange(source, line.contentStart, end)[1],
      `\`state ${name}\` needs an initial value.`,
      example,
    );
    return null;
  }
  let schema: Code | null = null;
  let type: Code | null = null;
  if (source[after] === ":") {
    const [s, e] = trimRange(source, after + 1, equals);
    if (s === e) {
      report(ctx, "WHIP2008", after, equals + 1, "Expected a type or a `t.` schema after `:`.", example);
    } else if (source.startsWith("t.", s)) schema = codeAt(ctx, s, e, "expression");
    else type = codeAt(ctx, s, e, "type");
  }
  const init = codeAt(ctx, equals + 1, end, "expression");
  return { kind: "State", name, schema, type, init, span: span(ctx, line.contentStart, init.span.end.offset) };
}

function parseAction(ctx: Context, index: number, keywordEnd: number): Action | null {
  const { source } = ctx;
  const line = lineAt(ctx, index);
  const named = nameAfter(ctx, keywordEnd, "action", "action save()");
  if (named === null) {
    skipDeeper(ctx, index, line.end, false);
    return null;
  }
  const [name, nameEnd] = named;
  if (source[nameEnd] !== "(") {
    report(
      ctx,
      "WHIP2008",
      line.contentStart,
      nameEnd,
      `\`action ${name}\` needs a parameter list touching its name.`,
      `Write \`action ${name}()\`.`,
    );
    skipDeeper(ctx, index, line.end, false);
    return null;
  }
  const match = matchBracket(source, nameEnd, source.length);
  let params: ActionParam[] = [];
  let close = lineEndAt(ctx, nameEnd);
  if (match.closed) {
    close = match.end;
    params = parseParams(ctx, nameEnd + 1, match.end - 1);
  } else reportUnclosed(ctx, match.openAt);
  const [restStart, restEnd] = trimRange(source, close, lineEndAt(ctx, Math.max(close - 1, nameEnd)));
  if (restStart < restEnd) {
    report(
      ctx,
      "WHIP2011",
      restStart,
      restEnd,
      "Unexpected text after the parameter list.",
      "Put the action's code on the lines below, indented.",
    );
  }
  consumeThrough(ctx, Math.max(close - 1, nameEnd));
  const body = parseBody(ctx, line.indentWidth);
  return { kind: "Action", name, params, body, span: span(ctx, line.contentStart, body?.span.end.offset ?? close) };
}

function parseParams(ctx: Context, start: number, end: number): ActionParam[] {
  const { source } = ctx;
  const params: ActionParam[] = [];
  let from = start;
  for (;;) {
    const comma = findTopLevel(source, from, end, (i) => source[i] === ",");
    const to = comma === -1 ? end : comma;
    const [s, e] = trimRange(source, from, to);
    if (s < e) {
      const param = parseParam(ctx, s, e);
      if (param !== null) params.push(param);
    } else if (comma !== -1) {
      report(ctx, "WHIP2008", comma, comma + 1, "Expected a parameter before this comma.", "Remove the extra comma.");
    }
    if (comma === -1) return params;
    from = comma + 1;
  }
}

function parseParam(ctx: Context, start: number, end: number): ActionParam | null {
  const { source } = ctx;
  const nameEnd = readIdentifier(source, start);
  const name = source.slice(start, nameEnd);
  const colon = skipSpaces(source, nameEnd, end);
  if (name === "" || source[colon] !== ":") {
    report(
      ctx,
      "WHIP2008",
      start,
      end,
      name === "" ? "Expected a parameter name." : `Parameter \`${name}\` needs a \`t\` schema.`,
      `Write \`${name || "id"}: t.Integer()\`. Every action parameter is validated with a schema.`,
    );
    return null;
  }
  const schema = codeAt(ctx, colon + 1, end, "expression");
  return { kind: "ActionParam", name, schema, span: span(ctx, start, end) };
}

/** The lines indented under an action, as statements. A multi-line string or bracket keeps going. */
function parseBody(ctx: Context, base: number): Code | null {
  let first = -1;
  let last = -1;
  let unclosed = false;
  let k = ctx.cursor;
  while (k < ctx.lines.length) {
    const line = lineAt(ctx, k);
    if (line.blank) {
      k++;
      continue;
    }
    if (line.indentWidth <= base) break;
    if (line.tabAt !== -1) {
      report(
        ctx,
        "WHIP1001",
        line.tabAt,
        line.tabAt + 1,
        "Tabs are not allowed for indentation.",
        "Indent with two spaces per level.",
      );
    }
    if (first === -1) first = k;
    const result = codeLineEnd(ctx, line.contentStart);
    unclosed ||= !result.closed;
    last = lineIndexAt(ctx.lines, result.end);
    k = last + 1;
  }
  if (first === -1) return null;
  ctx.cursor = last + 1;
  const code = buildCode(ctx, lineAt(ctx, first).start, lineAt(ctx, last).end);
  if (!unclosed) validateCode(ctx, code, "statements");
  return code;
}

/**
 * `fetch name = url`, `fetch name: Type = url` or `fetch name = url, { options }` (decision 0500). The URL is
 * everything up to the first top-level comma; the options are the object literal after it.
 */
function parseFetch(ctx: Context, index: number, keywordEnd: number): Fetch | null {
  const { source } = ctx;
  const line = lineAt(ctx, index);
  const { end } = codeLineEnd(ctx, keywordEnd);
  skipDeeper(ctx, index, end);
  const named = nameAfter(ctx, keywordEnd, "fetch", "fetch posts = `/api/posts`");
  if (named === null) return null;
  const [name, nameEnd] = named;
  const after = skipSpaces(source, nameEnd, end);
  const equals = findEquals(ctx, nameEnd, end);
  const example = `Write \`fetch ${name} = "/api/${name}"\` or \`fetch ${name}: Type = url\`.`;
  if ((source[after] !== ":" && source[after] !== "=") || equals === -1) {
    report(
      ctx,
      "WHIP2008",
      line.contentStart,
      trimRange(source, line.contentStart, end)[1],
      `\`fetch ${name}\` needs a URL after \`=\`.`,
      example,
    );
    return null;
  }
  let type: Code | null = null;
  if (source[after] === ":") {
    const [s, e] = trimRange(source, after + 1, equals);
    if (s === e) report(ctx, "WHIP2008", after, equals + 1, "Expected the type of the data after `:`.", example);
    else type = codeAt(ctx, s, e, "type");
  }
  const comma = findTopLevel(source, equals + 1, end, (i) => source[i] === ",");
  const urlEnd = comma === -1 ? end : comma;
  const [urlStart, urlStop] = trimRange(source, equals + 1, urlEnd);
  if (urlStart === urlStop) {
    report(ctx, "WHIP2008", equals, equals + 1, `\`fetch ${name}\` needs a URL after \`=\`.`, example);
    return null;
  }
  const url = codeAt(ctx, equals + 1, urlEnd, "expression");
  let options: Code | null = null;
  if (comma !== -1) {
    const [s, e] = trimRange(source, comma + 1, end);
    if (s === e || source[s] !== "{" || source[e - 1] !== "}") {
      report(
        ctx,
        "WHIP2008",
        comma,
        Math.max(e, comma + 1),
        "The options of a `fetch` line are one object literal after the URL.",
        `Write \`fetch ${name} = url, { lazy: true }\`.`,
      );
      return null;
    }
    options = codeAt(ctx, s, e, "expression");
  }
  const last = options ?? url;
  return {
    kind: "Fetch",
    name,
    nameSpan: span(ctx, nameEnd - name.length, nameEnd),
    type,
    url,
    options,
    span: span(ctx, line.contentStart, last.span.end.offset),
  };
}
