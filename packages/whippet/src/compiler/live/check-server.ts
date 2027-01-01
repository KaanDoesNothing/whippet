/**
 * Checks of the `@server` section that need scope analysis (decision 0171): what each declaration may use and
 * change. Server state changes only in actions (WHIP3009); `guard` runs before state exists, and loads run after
 * the action, so neither is in scope where it would not have a value yet (WHIP3013). Every action parameter
 * needs a `t` schema, and every name is declared once (WHIP2008).
 */
import type { Action, Code, File, State } from "../ast";
import { codeSpan } from "../codegen/positions";
import type { Diagnostic, DiagnosticCode, Span } from "../diagnostics";
import { importNames, parseCode } from "../ts";
import { SERVER_BUILTINS, type FileNames, type NameKind } from "./names";
import { freeReferences, type Reference } from "./scope";
import { propLocal } from "../props";

/** Where diagnostics of the live checks go. */
export interface LiveCheck {
  readonly source: string;
  readonly names: FileNames;
  readonly diagnostics: Diagnostic[];
}

/**
 * Adds an error diagnostic.
 *
 * @example
 * ```ts
 * report(c, "WHIP3008", "Add a key.", span, "Write `key item.id`.");
 * ```
 */
export function report(c: LiveCheck, code: DiagnosticCode, message: string, span: Span, suggestion?: string): void {
  c.diagnostics.push(
    suggestion === undefined
      ? { code, severity: "error", message, span }
      : { code, severity: "error", message, span, suggestion },
  );
}

/**
 * The span of a reference found in `code`.
 *
 * @example
 * ```ts
 * report(c, "WHIP3009", message, referenceSpan(c, code, ref));
 * ```
 */
export function referenceSpan(c: LiveCheck, code: Code, ref: { start: number; end: number }): Span {
  return codeSpan(c.source, code, ref.start, ref.end - ref.start);
}

/**
 * The message for changing a server-side name outside an action, or `null` when `kind` may change.
 *
 * @example
 * ```ts
 * changeMessage("page", "state", "in a handler"); // "`page` is server state: it can only change in an action, ..."
 * ```
 */
export function changeMessage(name: string, kind: NameKind | undefined, where: string): string | null {
  switch (kind) {
    case "state":
      return `\`${name}\` is server state: it can only change in an action, not ${where}.`;
    case "load":
      return `\`${name}\` is a load: it is computed again before every render and cannot be changed.`;
    case "prop":
      return `\`${name}\` is a prop: it cannot be changed.`;
    default:
      return null;
  }
}

const CHANGE_HELP = "Change it in an `action`, and call the action from the markup.";

/** Free references of a piece of code; empty when it does not parse (the parser reported that). */
function referencesOf(code: Code, kind: "expression" | "statements", bound: Iterable<string> = []): Reference[] {
  const node = parseCode(code.code, kind);
  return node === null ? [] : freeReferences(node, bound);
}

interface Rules {
  /** Where the code is, for messages: "in a guard". */
  readonly where: string;
  /** Kinds that have no value yet where this code runs, with the reason. */
  readonly unavailable: Partial<Record<NameKind, string>>;
  /** Server state may be assigned (actions). */
  readonly writes: boolean;
}

function checkCode(
  c: LiveCheck,
  code: Code,
  kind: "expression" | "statements",
  rules: Rules,
  bound: readonly string[] = [],
): void {
  for (const ref of referencesOf(code, kind, bound)) {
    const nameKind = c.names.kinds.get(ref.name);
    const reason = nameKind === undefined ? undefined : rules.unavailable[nameKind];
    if (reason !== undefined) {
      report(c, "WHIP3013", `\`${ref.name}\` is not available ${rules.where}: ${reason}`, referenceSpan(c, code, ref));
      continue;
    }
    if (ref.write === null || (rules.writes && nameKind === "state")) continue;
    const message = changeMessage(ref.name, nameKind, rules.where);
    if (message !== null) report(c, "WHIP3009", message, referenceSpan(c, code, ref), CHANGE_HELP);
  }
}

const CLIENT = "client state exists only in the browser.";
// Decision 0009: a store never reaches the server by itself.
const STORE =
  "a store exists only in the browser; pass what an action needs as an argument, as in `checkout(cart.items)`.";
const LOAD_AFTER = "loads run after the action, before each render.";

const GUARD: Rules = {
  where: "in a guard",
  unavailable: {
    state: "the guard runs before state is created and before every action, so it sees only props and `ctx`.",
    load: "the guard runs before the loads.",
    client: CLIENT,
    store: STORE,
  },
  writes: false,
};

// Topics are computed right after the guard (decision 0420), from props and `ctx` only, so the browser never
// chooses one.
const LISTEN: Rules = {
  where: "in a listen line",
  unavailable: {
    state: "topics are computed after the guard, before state, from props and `ctx` only.",
    load: "topics are computed before the loads.",
    client: CLIENT,
    store: STORE,
  },
  writes: false,
};

const INIT: Rules = {
  where: "in a state's initial value",
  unavailable: { load: "state is created before the first loads run.", client: CLIENT, store: STORE },
  writes: false,
};

const LOAD: Rules = { where: "in a load", unavailable: { client: CLIENT, store: STORE }, writes: false };

const ACTION: Rules = {
  where: "in an action",
  unavailable: { load: LOAD_AFTER, client: CLIENT, store: STORE },
  writes: true,
};

const IS_SCHEMA = /^t\s*\./;

function checkNames(c: LiveCheck, file: File): void {
  const builtins = new Set(SERVER_BUILTINS);
  const seen = new Set<string>();
  const declare = (name: string, span: Span): void => {
    if (builtins.has(name)) {
      report(c, "WHIP2008", `\`${name}\` is a built-in of \`@server\`.`, span, "Give it another name.");
    } else if (seen.has(name)) {
      report(c, "WHIP2008", `\`${name}\` is already declared.`, span, "Give one of them another name.");
    }
    seen.add(name);
  };
  // A built-in wins over an import of the same name in the whole component, template included, so the import
  // would be dead code that type-checks strangely: `t("key")` from whippet-lang/i18n calls the schema builder
  // (decision 0883). Elysia's `t` is the built-in itself.
  for (const node of file.imports) {
    for (const name of importNames(node.statement.code)) {
      if (!builtins.has(name) || (name === "t" && node.source === "elysia")) continue;
      const translate = name === "t" && node.source.startsWith("whippet-lang/i18n");
      report(
        c,
        "WHIP2008",
        `The import \`${name}\` is hidden by the built-in \`${name}\` of \`@server\`${name === "t" ? ", the schema builder" : ""}.`,
        node.span,
        translate
          ? "Import `translate` from whippet-lang/i18n instead: it is the same function as its `t`."
          : `Import it under another name: \`{ ${name} as other }\`.`,
      );
    }
  }
  for (const prop of file.props?.props ?? []) declare(propLocal(prop.name), prop.span);
  for (const declaration of file.server?.declarations ?? []) {
    if (declaration.kind !== "Guard" && declaration.kind !== "Listen" && declaration.kind !== "Refresh") {
      declare(declaration.name, declaration.span);
    }
  }
  for (const state of file.client?.states ?? []) declare(state.name, state.span);
}

/** Names the action endpoint refuses (decision 0182): members of `Object.prototype`, and `prototype`. */
const RESERVED_ACTIONS: ReadonlySet<string> = new Set([
  "constructor",
  "__proto__",
  "__defineGetter__",
  "__defineSetter__",
  "__lookupGetter__",
  "__lookupSetter__",
  "hasOwnProperty",
  "isPrototypeOf",
  "propertyIsEnumerable",
  "toLocaleString",
  "toString",
  "valueOf",
  "prototype",
]);

function checkAction(c: LiveCheck, action: Action): void {
  if (RESERVED_ACTIONS.has(action.name)) {
    report(
      c,
      "WHIP2008",
      `\`${action.name}\` cannot be an action name: the server never calls an action named like a built-in object member.`,
      action.span,
      "Give the action another name.",
    );
  }
  const params = new Set<string>();
  for (const param of action.params) {
    if (params.has(param.name)) {
      report(c, "WHIP2008", `Parameter \`${param.name}\` is already declared.`, param.span, "Rename one of them.");
    }
    params.add(param.name);
    if (!IS_SCHEMA.test(param.schema.code)) {
      report(
        c,
        "WHIP2008",
        `Parameter \`${param.name}\` needs a \`t\` schema, not a TypeScript type.`,
        param.schema.span,
        `Write \`${param.name}: t.Integer()\` or another \`t\` schema: the server validates every argument with it.`,
      );
    }
  }
  if (action.body !== null) checkCode(c, action.body, "statements", ACTION, [...params]);
}

/**
 * Checks the `@server` section of a live component.
 *
 * @example
 * ```ts
 * checkServer({ source, names: fileNames(file), diagnostics: [] }, file);
 * ```
 */
export function checkServer(c: LiveCheck, file: File): void {
  if (file.server === null) return;
  if (file.route !== null) {
    report(
      c,
      "WHIP3014",
      "A page with `@route` cannot have `@server`: an action re-renders the live component without the request's route data.",
      file.server.span,
      "Move the live part into its own component and render it from the page, passing what it needs as props.",
    );
  }
  checkNames(c, file);
  let refresh = false;
  for (const declaration of file.server.declarations) {
    switch (declaration.kind) {
      case "Refresh":
        // One interval per component; a second line would leave the reader guessing which one wins (0535).
        if (refresh) {
          report(c, "WHIP2008", "A component has one `refresh` line.", declaration.span, "Remove the other one.");
        }
        refresh = true;
        break;
      case "Guard":
        checkCode(c, declaration.expression, "expression", GUARD);
        break;
      case "Listen":
        checkCode(c, declaration.expression, "expression", LISTEN);
        break;
      case "State":
        checkState(c, declaration);
        break;
      case "Load":
        checkCode(c, declaration.expression, "expression", LOAD);
        break;
      case "Action":
        checkAction(c, declaration);
        break;
    }
  }
}

function checkState(c: LiveCheck, state: State): void {
  checkCode(c, state.init, "expression", INIT);
  if (state.schema !== null) checkCode(c, state.schema, "expression", INIT);
}
