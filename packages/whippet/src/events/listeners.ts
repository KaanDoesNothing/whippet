/**
 * The listener registry and `emit` (decision 0576). Listeners are registered by id: the file's name in
 * `app/listeners` (`users/welcome.ts` is `users:welcome`), with `.<n>` for each item of an exported array. A queued
 * listener becomes the job `listener:<id>`, so a worker in another process finds it after importing the folder.
 */
import { t } from "elysia";
import { assertJson } from "../live/json";
import { defineJob, type Job } from "../jobs/define";
import { enqueue, jobsNow } from "../jobs/enqueue";
import { jobsState, RECENT_EVENTS } from "../jobs/state";
import type { AppEvent, Listener } from "./define";

const QUEUED_PAYLOAD = t.Object({ payload: t.Unknown() });

interface Registered {
  readonly id: string;
  readonly listener: Listener;
  readonly job: Job<typeof QUEUED_PAYLOAD> | null;
}

const REGISTRY = Symbol.for("whippet.events.listeners");

function registry(): Map<string, Registered> {
  const existing: unknown = Reflect.get(globalThis, REGISTRY);
  // Only this module writes the symbol, always with this map.
  if (existing instanceof Map) return existing as Map<string, Registered>;
  const created = new Map<string, Registered>();
  Reflect.set(globalThis, REGISTRY, created);
  return created;
}

function isListener(value: unknown): value is Listener {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "handler") === "function" &&
    typeof Reflect.get(value, "event") === "object"
  );
}

/**
 * Registers `listener` under `id`, replacing an earlier one with the same id. A queued listener also defines its
 * job. The app's listener files are registered at startup; call this for listeners made in code.
 *
 * @example
 * ```ts
 * addListener("audit", defineListener(userRegistered, (payload) => audit.push(payload)));
 * ```
 */
export function addListener<Payload>(id: string, listener: Listener<Payload>): void {
  const options = listener.options;
  const job =
    options.queued === true
      ? defineJob({
          name: `listener:${id}`,
          schema: QUEUED_PAYLOAD,
          ...(options.retries === undefined ? {} : { retries: options.retries }),
          ...(options.backoff === undefined ? {} : { backoff: options.backoff }),
          ...(options.timeout === undefined ? {} : { timeout: options.timeout }),
          ...(options.queue === undefined ? {} : { queue: options.queue }),
          run: async ({ payload }) => {
            // `emit` checked the payload against the event before queueing it.
            await listener.handler(payload as Payload, { event: listener.event.name });
          },
        })
      : null;
  // Stored without its payload type: `emit` only hands a listener payloads of its own event.
  registry().set(id, { id, listener: listener as unknown as Listener, job });
}

/**
 * Forgets every listener; for tests.
 *
 * @example
 * ```ts
 * afterEach(() => clearListeners());
 * ```
 */
export function clearListeners(): void {
  registry().clear();
}

/**
 * Registers the default export of a listener file: one listener or an array.
 *
 * @example
 * ```ts
 * loadListener("users:welcome", file, await import(file));
 * ```
 */
export function loadListener(name: string, file: string, module: unknown): void {
  const value: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
  const items: unknown[] = Array.isArray(value) ? value : [value];
  items.forEach((item, index) => {
    if (!isListener(item)) {
      throw new TypeError(`whippet: ${file} must export default defineListener(event, handler) or an array of them.`);
    }
    addListener(items.length === 1 ? name : `${name}.${String(index)}`, item);
  });
}

/**
 * The ids of the registered listeners of `event`, sorted.
 *
 * @example
 * ```ts
 * listenersOf("user.registered"); // ["send-welcome", "users:audit"]
 * ```
 */
export function listenersOf(event: string): string[] {
  return [...registry().values()]
    .filter((entry) => entry.listener.event.name === event)
    .map((entry) => entry.id)
    .sort();
}

/**
 * Emits `event`: checks the payload against its schema, runs inline listeners one after another (a throw stops
 * the rest and rejects), and queues one job per queued listener. Resolves once inline listeners finished and
 * queued ones are stored. A string names an event without a schema, as model events do.
 *
 * @example
 * ```ts
 * import { emit } from "whippet-lang/events";
 * import { userRegistered } from "../events";
 *
 * await emit(userRegistered, { userId: user.id, email: user.email });
 * ```
 */
export async function emit<Payload>(event: AppEvent<Payload> | string, payload: Payload): Promise<void> {
  const name = typeof event === "string" ? event : event.name;
  if (typeof event !== "string") event.check(payload);
  const state = jobsState();
  await state.loading;
  const listeners = [...registry().values()]
    .filter((entry) => entry.listener.event.name === name)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const queued = listeners.filter((entry) => entry.job !== null);
  if (queued.length > 0) assertJson(payload, `emit(${JSON.stringify(name)}) payload`);
  state.events.push({ name, at: jobsNow(), listeners: listeners.length, queued: queued.length });
  if (state.events.length > RECENT_EVENTS) state.events.shift();
  for (const entry of listeners) {
    if (entry.job === null) await entry.listener.handler(payload, { event: name });
    else await enqueue(entry.job, { payload });
  }
}
