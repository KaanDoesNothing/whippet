/**
 * File sections: `@import`, `@props`, `@route`, `@server`, `@client` and `@style`, in the order the language requires.
 */
import type { ast } from "whippet-lang/compiler";
import { verbatim } from "../source";
import { blockCode, entry, indent, inlineCode, width, type Entry, type PrintContext } from "./context";

/**
 * Prints the sections of a file, appending entries to `out`.
 *
 * @example
 * ```ts
 * const out: Entry[] = [];
 * printSections(ctx, file, out);
 * ```
 */
export function printSections(ctx: PrintContext, file: ast.File, out: Entry[]): void {
  for (const node of file.imports) out.push(entry(node.span.start.offset, 0, `@${blockCode(ctx, node.statement)}`));
  if (file.props !== null) {
    out.push(entry(file.props.span.start.offset, 0, "@props"));
    const lines: Entry[] = [];
    for (const prop of file.props.props) {
      // A rest prop (decision 0652) is a name alone.
      if (prop.rest === true) {
        lines.push(entry(prop.span.start.offset, 1, `...${prop.name}`));
        continue;
      }
      const fallback = prop.defaultValue === null ? "" : ` = ${inlineCode(ctx, prop.defaultValue)}`;
      lines.push(entry(prop.span.start.offset, 1, `${prop.name}: ${verbatim(ctx.source, prop.type)}${fallback}`));
    }
    // Declared events (decision 0671) keep their place among the props.
    for (const event of file.props.events) {
      lines.push(entry(event.span.start.offset, 1, `on:${event.name}: ${verbatim(ctx.source, event.type)}`));
    }
    // The `children:` line (decision 0690) lists component names.
    const { parts } = file.props;
    if (parts !== undefined) {
      lines.push(
        entry(parts.span.start.offset, 1, `children: ${parts.components.map((part) => part.name).join(" | ")}`),
      );
    }
    out.push(...lines.sort((a, b) => a.start - b.start));
  }
  if (file.route !== null) {
    const { route } = file;
    out.push(entry(route.span.start.offset, 0, "@route"));
    for (const node of [route.params, route.query]) {
      if (node !== null) out.push(entry(node.span.start.offset, 1, `${node.name}: ${inlineCode(ctx, node.schema)}`));
    }
    for (const load of route.loads) printDeclaration(ctx, load, out);
  }
  if (file.server !== null) {
    out.push(entry(file.server.span.start.offset, 0, "@server"));
    for (const declaration of file.server.declarations) printDeclaration(ctx, declaration, out);
  }
  if (file.client !== null) {
    out.push(entry(file.client.span.start.offset, 0, "@client"));
    // `store name` lines (decision 0009) keep their place among the states.
    const lines = [
      ...file.client.states.map((state) => entry(state.span.start.offset, 1, printState(ctx, state))),
      ...file.client.stores.map((line) => entry(line.span.start.offset, 1, `store ${line.name}`)),
      ...file.client.fetches.map((line) => entry(line.span.start.offset, 1, printFetch(ctx, line))),
    ];
    out.push(...lines.sort((a, b) => a.start - b.start));
  }
  if (file.style !== null) printStyle(ctx, file.style, out);
}

function printState(ctx: PrintContext, state: ast.State): string {
  const annotation =
    state.schema !== null
      ? `: ${inlineCode(ctx, state.schema)}`
      : state.type !== null
        ? `: ${verbatim(ctx.source, state.type)}`
        : "";
  return `state ${state.name}${annotation} = ${inlineCode(ctx, state.init)}`;
}

/** `fetch name: Type = url, { options }` (decision 0500). */
function printFetch(ctx: PrintContext, line: ast.Fetch): string {
  const annotation = line.type === null ? "" : `: ${verbatim(ctx.source, line.type)}`;
  const options = line.options === null ? "" : `, ${inlineCode(ctx, line.options)}`;
  return `fetch ${line.name}${annotation} = ${inlineCode(ctx, line.url)}${options}`;
}

function printDeclaration(ctx: PrintContext, node: ast.ServerDeclaration, out: Entry[]): void {
  const at = node.span.start.offset;
  switch (node.kind) {
    case "Guard":
      out.push(entry(at, 1, `guard ${inlineCode(ctx, node.expression)}`));
      return;
    case "Refresh":
      // The author's unit stays (`120s` is not rewritten to `2m`); only the spacing is normalized (decision 0535).
      out.push(entry(at, 1, ctx.source.text.slice(at, node.span.end.offset).trim().replace(/\s+/g, " ")));
      return;
    case "Listen":
      out.push(entry(at, 1, `listen ${inlineCode(ctx, node.expression)}`));
      return;
    case "State":
      out.push(entry(at, 1, printState(ctx, node)));
      return;
    case "Load":
      out.push(entry(at, 1, `load ${node.name} = ${inlineCode(ctx, node.expression)}`));
      return;
    case "Action":
      out.push(entry(at, 1, printActionHead(ctx, node)));
      if (node.body !== null) {
        // The body starts at the beginning of its first line, so the code as written carries its indentation.
        out.push({ start: node.body.span.start.offset, level: 2, text: blockCode(ctx, node.body), absolute: true });
      }
  }
}

/** `action name(params)`, with one parameter per line when written so or when too long (decision 0071). */
function printActionHead(ctx: PrintContext, node: ast.Action): string {
  const params = node.params.map((param) => `${param.name}: ${inlineCode(ctx, param.schema)}`);
  const oneLine = `action ${node.name}(${params.join(", ")})`;
  const open = ctx.source.text.indexOf("(", node.span.start.offset);
  const first = node.params[0];
  const writtenBroken = first !== undefined && ctx.source.text.slice(open + 1, first.span.start.offset).includes("\n");
  const multiline = params.some((param) => param.includes("\n"));
  if (!writtenBroken && !multiline && width(indent(1) + oneLine) <= ctx.printWidth) return oneLine;
  const lines = params.map((param) => `${indent(2)}${param},`);
  return [`action ${node.name}(`, ...lines, `${indent(1)})`].join("\n");
}

function printStyle(ctx: PrintContext, style: ast.StyleSection, out: Entry[]): void {
  const lang = style.lang === "css" ? "" : ` ${style.lang}`;
  out.push(entry(style.span.start.offset, 0, `@style${lang}${style.scoped ? "" : " global"}`));
  const body = verbatim(ctx.source, style.source);
  if (body.trim() === "") return;
  // A stylesheet is kept exactly as written: Sass depends on its indentation, and CSS is not Whippet's to format.
  out.push({ start: style.source.span.start.offset, level: 1, text: body, absolute: true });
}
