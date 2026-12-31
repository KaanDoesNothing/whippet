/**
 * Model events (decision 0555): after a write commits, listeners registered with `db.<model>.on(...)` run, and the
 * real-time hub gets `model:<name>` with the event and the ids, never row data, so live queries can reload what
 * the viewer may see.
 */
import { emit } from "../events/listeners";
import { publish } from "../realtime/hub";
import { purgeTags } from "../server/cache-tags";
import type { RawRow } from "./driver";

/**
 * What a write did.
 *
 * @example
 * ```ts
 * const event: ModelEvent = "created";
 * ```
 */
export type ModelEvent = "created" | "updated" | "deleted";

/**
 * What a listener receives: the model, the event, the primary keys and the rows as they are now (as they were, for
 * a hard delete).
 *
 * @example
 * ```ts
 * db.users.on("created", (change: ModelChange<User>) => sendWelcome(change.rows));
 * ```
 */
export interface ModelChange<Row = RawRow> {
  readonly model: string;
  readonly event: ModelEvent;
  readonly ids: readonly (string | number)[];
  readonly rows: readonly Row[];
}

/**
 * A listener of model events. A listener that throws makes the write's call reject, after the write committed.
 *
 * @example
 * ```ts
 * const listener: ModelListener = (change) => console.log(change.model, change.event, change.ids);
 * ```
 */
export type ModelListener<Row = RawRow> = (change: ModelChange<Row>) => void | Promise<void>;

/** Ids per hub message: 200 uuids stay far below the hub's 16 KiB limit for a detail. */
const IDS_PER_MESSAGE = 200;

/**
 * The topic a model's changes are published on.
 *
 * @example
 * ```ts
 * modelTopic("users"); // "model:users"
 * ```
 */
export function modelTopic(model: string): string {
  return `model:${model}`;
}

/** Listeners per model name, shared by a data object and its transactions. */
export type Listeners = Map<string, Map<ModelEvent, Set<ModelListener>>>;

/**
 * Adds a listener and returns the function that removes it.
 *
 * @example
 * ```ts
 * const stop = listen(listeners, "users", "created", (change) => {});
 * ```
 */
export function listen(listeners: Listeners, model: string, event: ModelEvent, listener: ModelListener): () => void {
  let byEvent = listeners.get(model);
  if (byEvent === undefined) listeners.set(model, (byEvent = new Map<ModelEvent, Set<ModelListener>>()));
  let set = byEvent.get(event);
  if (set === undefined) byEvent.set(event, (set = new Set()));
  set.add(listener);
  return () => set.delete(listener);
}

/**
 * Runs the listeners of a change, then publishes its ids to the hub unless the model turned publishing off.
 *
 * @example
 * ```ts
 * await dispatch(listeners, change, true);
 * ```
 */
export async function dispatch(listeners: Listeners, change: ModelChange, publishes: boolean): Promise<void> {
  if (change.ids.length === 0) return;
  // Pages that read this model are stale now, in the page cache and at the CDN (decision 0744). Never throws.
  await purgeTags([change.model]);
  for (const listener of listeners.get(change.model)?.get(change.event) ?? []) await listener(change);
  // App-wide listeners (`whippet-lang/events`) hear `model:users.created` with the ids, as the hub does.
  await emit(`${modelTopic(change.model)}.${change.event}`, {
    model: change.model,
    event: change.event,
    ids: change.ids,
  });
  if (!publishes) return;
  for (let start = 0; start < change.ids.length; start += IDS_PER_MESSAGE) {
    await publish(modelTopic(change.model), {
      event: change.event,
      ids: change.ids.slice(start, start + IDS_PER_MESSAGE),
    });
  }
}
