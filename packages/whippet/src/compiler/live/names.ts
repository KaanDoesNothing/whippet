/**
 * What each name declared at the top of a file is: a prop, an import, a server state, a load, an action, a
 * client state, a store declared with a `store` line (decision 0009) or a built-in of `@server`. The live checks and code generation classify free references with
 * this table after scope analysis has ruled out local declarations (decision 0171).
 */
import type { Action, File, State } from "../ast";
import { importNames } from "../ts";

/** The kind of a file-level name. */
export type NameKind = "prop" | "import" | "state" | "load" | "action" | "client" | "store" | "builtin";

/** The file-level names of a component. */
export interface FileNames {
  /** The file has `@server`. */
  readonly live: boolean;
  readonly kinds: ReadonlyMap<string, NameKind>;
  /** Server states by name. */
  readonly states: ReadonlyMap<string, State>;
  /** Actions by name. */
  readonly actions: ReadonlyMap<string, Action>;
  /** Imported names that a `store` line declares to be stores. */
  readonly stores: ReadonlySet<string>;
}

/** Built-ins of `@server`: in scope in the server section and in the markup of a live component. */
export const SERVER_BUILTINS: readonly string[] = ["ctx", "t", "fail", "dispatch", "redirect", "errors", "pending"];

/**
 * Collects the file-level names of `file`. When a name is declared twice the later declaration wins here;
 * the duplicate itself is reported by the server checks.
 *
 * @example
 * ```ts
 * fileNames(parse(source, "Orders.whip").file).kinds.get("page"); // "state"
 * ```
 */
export function fileNames(file: File): FileNames {
  const kinds = new Map<string, NameKind>();
  const states = new Map<string, State>();
  const actions = new Map<string, Action>();
  for (const node of file.imports) for (const name of importNames(node.statement.code)) kinds.set(name, "import");
  if (file.server !== null) for (const name of SERVER_BUILTINS) kinds.set(name, "builtin");
  for (const prop of file.props?.props ?? []) kinds.set(prop.name, "prop");
  for (const declaration of file.server?.declarations ?? []) {
    switch (declaration.kind) {
      case "State":
        kinds.set(declaration.name, "state");
        states.set(declaration.name, declaration);
        break;
      case "Load":
        kinds.set(declaration.name, "load");
        break;
      case "Action":
        kinds.set(declaration.name, "action");
        actions.set(declaration.name, declaration);
        break;
      case "Guard":
        break;
    }
  }
  for (const state of file.client?.states ?? []) kinds.set(state.name, "client");
  const stores = new Set<string>();
  // Only an import can be a store; a `store` line naming anything else is reported by the client checks.
  for (const line of file.client?.stores ?? []) {
    if (kinds.get(line.name) !== "import") continue;
    kinds.set(line.name, "store");
    stores.add(line.name);
  }
  return { live: file.server !== null, kinds, states, actions, stores };
}
