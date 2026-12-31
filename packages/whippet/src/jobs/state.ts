/**
 * The jobs state of a process (decision 0570): the queue backend, the defined jobs and the recent events. Kept on
 * `globalThis` like the real-time hub (0421), so the plugin's copy of the module and the app's share it.
 */
import type { QueueBackend } from "./backend";
import type { Job } from "./define";
import { memoryBackend } from "./memory";

/**
 * One emitted event, as the DevTools Jobs tab lists it.
 *
 * @example
 * ```ts
 * const seen: EmittedEvent = { name: "user.registered", at: Date.now(), listeners: 2, queued: 1 };
 * ```
 */
export interface EmittedEvent {
  readonly name: string;
  readonly at: number;
  readonly listeners: number;
  readonly queued: number;
}

/**
 * Everything the jobs modules share.
 *
 * @example
 * ```ts
 * jobsState().jobs.get("emails:welcome");
 * ```
 */
export interface JobsState {
  backend: QueueBackend;
  readonly jobs: Map<string, Job>;
  /** Resolves once the app's job, listener and notification files were imported. */
  loading: Promise<void>;
  /** Called after a job was queued, so idle workers in this process look at once. */
  readonly wakers: Set<() => void>;
  readonly events: EmittedEvent[];
  /** Every queue a job was defined or queued for in this process; workers without a list serve these. */
  readonly queues: Set<string>;
  /** Stops of the running worker groups, for graceful shutdown. */
  readonly stops: Set<() => Promise<void>>;
}

const STATE = Symbol.for("whippet.jobs.state");

/** How many emitted events the DevTools keep. */
export const RECENT_EVENTS = 50;

/**
 * The process's jobs state, created on first use with a memory backend.
 *
 * @example
 * ```ts
 * const { backend } = jobsState();
 * ```
 */
export function jobsState(): JobsState {
  const existing: unknown = Reflect.get(globalThis, STATE);
  // Only this module writes the symbol, always with a JobsState.
  if (existing !== undefined) return existing as JobsState;
  const state: JobsState = {
    backend: memoryBackend(),
    jobs: new Map(),
    loading: Promise.resolve(),
    wakers: new Set(),
    events: [],
    queues: new Set(["default"]),
    stops: new Set(),
  };
  Reflect.set(globalThis, STATE, state);
  return state;
}
