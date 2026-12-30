// The few parts of Alpine 3.17 and @alpinejs/morph that `alpine.ts` uses. Neither package ships types, and
// `@types/alpinejs` would describe much more than the runtime may touch (decision 0190).

declare module "alpinejs" {
  export interface Alpine {
    /** Wraps an object in a reactive proxy; effects that read it re-run when it changes. */
    reactive<T extends object>(value: T): T;
    /** Runs `callback` now and again whenever reactive data it read changes. */
    effect(callback: () => void): () => void;
    /** Stops an effect `effect` returned. */
    release(run: () => void): void;
    /** Registers a plugin such as morph. */
    plugin(plugin: (alpine: Alpine) => void): void;
    /** Present once the morph plugin is registered. */
    morph?: (from: Element, to: Element, options?: MorphOptions) => Element;
  }

  export interface MorphOptions {
    /** The identity of an element among its siblings; elements with different keys are never patched into each other. */
    key?: (element: Element) => string | null | undefined;
    /** Called before an element is patched; `skip()` leaves it and its children alone. */
    updating?: (from: Node, to: Node, childrenOnly: () => void, skip: () => void) => void;
  }

  const Alpine: Alpine;
  export default Alpine;
}

declare module "@alpinejs/morph" {
  import type { Alpine } from "alpinejs";
  const morph: (alpine: Alpine) => void;
  export default morph;
}
