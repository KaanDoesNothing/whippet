/**
 * Live components by stable id (the project-relative path without extension). Importing a compiled live
 * component registers it, so the action endpoint can find the component a signed snapshot names.
 *
 * A later registration under the same id replaces the earlier one: `bun --hot` re-evaluates a changed module,
 * and the new code must answer the next action.
 */
import type { LiveDefinition } from "./types";

/**
 * A registered live component.
 *
 * @example
 * ```ts
 * const entry: LiveComponent = { id: "views/Todos", name: "Todos", live };
 * ```
 */
export interface LiveComponent {
  readonly id: string;
  readonly name: string;
  readonly live: LiveDefinition;
}

const registry = new Map<string, LiveComponent>();

/**
 * Registers a live component under its id.
 *
 * @example
 * ```ts
 * registerLive({ id: "views/Todos", name: "Todos", live });
 * ```
 */
export function registerLive(entry: LiveComponent): void {
  registry.set(entry.id, entry);
}

/**
 * The live component registered under `id`, or `undefined` when no module with that id has been imported.
 *
 * @example
 * ```ts
 * const entry = findLive(snapshot.c);
 * ```
 */
export function findLive(id: string): LiveComponent | undefined {
  return registry.get(id);
}
