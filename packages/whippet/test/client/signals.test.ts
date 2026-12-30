/**
 * The runtime's reactivity (decision 0360): signals, computed values, effects and deep reactive objects, with the
 * behaviour the runtime relied on from Alpine: effects run at once, again in a microtask after a change, and their
 * runner runs them again at once.
 */
import { describe, expect, test } from "bun:test";
import { batch, computed, effect, reactive, release, signal, toRaw, untracked } from "../../src/client/signals";

/** Waits for the microtask in which scheduled effects run. */
const tick = () =>
  new Promise<void>((resolve) => {
    queueMicrotask(resolve);
  });

/** An effect that records every value `read` returns, one entry per run. */
function record<T>(read: () => T): { runs: T[]; run: () => void } {
  const runs: T[] = [];
  const run = effect(() => {
    runs.push(read());
  });
  return { runs, run };
}

describe("signal and effect", () => {
  test("an effect runs at once, then once per microtask after changes", async () => {
    const count = signal(0);
    const { runs } = record(() => count.value);
    expect(runs).toEqual([0]);
    count.value = 1;
    count.value = 2;
    expect(runs).toEqual([0]);
    await tick();
    expect(runs).toEqual([0, 2]);
  });

  test("writing the same value schedules nothing", async () => {
    const count = signal(1);
    const { runs } = record(() => count.value);
    count.value = 1;
    await tick();
    expect(runs).toEqual([1]);
  });

  test("a value changed and changed back still counts as a change, but runs once", async () => {
    const count = signal(1);
    const { runs } = record(() => count.value);
    count.value = 2;
    count.value = 1;
    await tick();
    expect(runs).toEqual([1, 1]);
  });

  test("the runner runs the effect at once and tracks afresh", async () => {
    const which = signal<"a" | "b">("a");
    const a = signal(1);
    const b = signal(2);
    const { runs, run } = record(() => (which.peek() === "a" ? a.value : b.value));
    which.value = "b";
    run();
    expect(runs).toEqual([1, 2]);
    a.value = 10;
    await tick();
    // No longer reads `a`.
    expect(runs).toEqual([1, 2]);
    b.value = 20;
    await tick();
    expect(runs).toEqual([1, 2, 20]);
  });

  test("dependencies follow branches: a branch not taken is not tracked", async () => {
    const flag = signal(true);
    const a = signal("a");
    const b = signal("b");
    const { runs } = record(() => (flag.value ? a.value : b.value));
    b.value = "B";
    await tick();
    expect(runs).toEqual(["a"]);
    flag.value = false;
    await tick();
    expect(runs).toEqual(["a", "B"]);
    a.value = "A";
    await tick();
    expect(runs).toEqual(["a", "B"]);
  });

  test("peek and untracked read without tracking", async () => {
    const a = signal(1);
    const b = signal(2);
    const { runs } = record(() => a.value + b.peek() + untracked(() => b.value));
    b.value = 3;
    await tick();
    expect(runs).toEqual([5]);
    a.value = 2;
    await tick();
    expect(runs).toEqual([5, 8]);
  });

  test("an effect that writes what it read does not loop", async () => {
    const count = signal(0);
    let runs = 0;
    effect(() => {
      runs += 1;
      count.value = count.value + 1;
    });
    await tick();
    expect(runs).toBe(1);
    expect(count.peek()).toBe(1);
  });

  test("effects that change each other settle in the same flush", async () => {
    const source = signal(1);
    const double = signal(0);
    const seen: number[] = [];
    effect(() => {
      double.value = source.value * 2;
    });
    effect(() => {
      seen.push(double.value);
    });
    source.value = 5;
    await tick();
    expect(seen).toEqual([2, 10]);
  });

  test("effects that keep changing each other stop with an error", () => {
    const a = signal(0);
    const b = signal(0);
    effect(() => {
      b.value = a.value + 1;
    });
    effect(() => {
      a.value = b.value + 1;
    });
    expect(() => {
      batch(() => {
        a.value = 100;
      });
    }).toThrow("more than 100 rounds");
  });
});

describe("batch", () => {
  test("runs the effects its changes made stale once, before it returns", () => {
    const first = signal("Ada");
    const last = signal("Byron");
    const { runs } = record(() => `${first.value} ${last.value}`);
    batch(() => {
      first.value = "Grace";
      last.value = "Hopper";
    });
    expect(runs).toEqual(["Ada Byron", "Grace Hopper"]);
  });

  test("nested batches run effects when the outermost ends, and return the value", () => {
    const count = signal(0);
    const { runs } = record(() => count.value);
    const result = batch(() => {
      batch(() => {
        count.value = 1;
      });
      expect(runs).toEqual([0]);
      count.value = 2;
      return "done";
    });
    expect(result).toBe("done");
    expect(runs).toEqual([0, 2]);
  });

  test("a failing effect does not stop the others, and its error is thrown after they ran", () => {
    const count = signal(0);
    const seen: number[] = [];
    effect(() => {
      if (count.value === 1) throw new Error("boom");
    });
    effect(() => {
      seen.push(count.value);
    });
    expect(() => {
      batch(() => {
        count.value = 1;
      });
    }).toThrow("boom");
    expect(seen).toEqual([0, 1]);
  });
});

describe("computed", () => {
  test("is lazy and cached", () => {
    const count = signal(2);
    let runs = 0;
    const double = computed(() => {
      runs += 1;
      return count.value * 2;
    });
    expect(runs).toBe(0);
    expect(double.value).toBe(4);
    expect(double.value).toBe(4);
    expect(runs).toBe(1);
    count.value = 3;
    expect(runs).toBe(1);
    expect(double.peek()).toBe(6);
    expect(runs).toBe(2);
  });

  test("a diamond updates without glitches: the effect sees one consistent state, once", () => {
    const name = signal("ada");
    const upper = computed(() => name.value.toUpperCase());
    const length = computed(() => name.value.length);
    const { runs } = record(() => `${upper.value}:${String(length.value)}`);
    batch(() => {
      name.value = "grace";
    });
    expect(runs).toEqual(["ADA:3", "GRACE:5"]);
  });

  test("a deep diamond computes each node once per change", () => {
    const a = signal(1);
    const counts = { b: 0, c: 0, d: 0 };
    const b = computed(() => {
      counts.b += 1;
      return a.value + 1;
    });
    const c = computed(() => {
      counts.c += 1;
      return a.value * 2;
    });
    const d = computed(() => {
      counts.d += 1;
      return b.value + c.value;
    });
    const { runs } = record(() => d.value);
    batch(() => {
      a.value = 2;
    });
    expect(runs).toEqual([4, 7]);
    expect(counts).toEqual({ b: 2, c: 2, d: 2 });
  });

  test("an unchanged result stops the update there", () => {
    const count = signal(1);
    const positive = computed(() => count.value > 0);
    const { runs } = record(() => positive.value);
    batch(() => {
      count.value = 2;
    });
    expect(runs).toEqual([true]);
    batch(() => {
      count.value = -1;
    });
    expect(runs).toEqual([true, false]);
  });

  test("an error is thrown to whoever reads it, and recovers once the input is fixed", () => {
    const input = signal<string | null>("ok");
    const length = computed(() => {
      if (input.value === null) throw new Error("no input");
      return input.value.length;
    });
    expect(length.value).toBe(2);
    input.value = null;
    expect(() => length.value).toThrow("no input");
    input.value = "fine";
    expect(length.value).toBe(4);
  });

  test("a computed value that reads itself throws", () => {
    const holder: { self: { readonly value: number } | null } = { self: null };
    const self = computed((): number => (holder.self === null ? 0 : holder.self.value + 1));
    holder.self = self;
    expect(() => self.value).toThrow("depends on itself");
  });
});

describe("cleanup and release", () => {
  test("a returned function runs before the next run and on release", async () => {
    const count = signal(0);
    const log: string[] = [];
    const run = effect(() => {
      const value = count.value;
      log.push(`run ${String(value)}`);
      return () => log.push(`cleanup ${String(value)}`);
    });
    count.value = 1;
    await tick();
    release(run);
    expect(log).toEqual(["run 0", "cleanup 0", "run 1", "cleanup 1"]);
  });

  test("a released effect never runs again, even if it was queued or called", async () => {
    const count = signal(0);
    const { runs, run } = record(() => count.value);
    count.value = 1;
    release(run);
    await tick();
    run();
    count.value = 2;
    await tick();
    expect(runs).toEqual([0]);
    // Releasing twice is harmless.
    release(run);
  });

  test("a released effect and the computed values only it read can be collected (no leaks)", () => {
    const count = signal(1);
    const refs: WeakRef<object>[] = [];
    (() => {
      const effectMarker = {};
      const computedMarker = {};
      const seen: object[] = [];
      const double = computed(() => {
        seen.push(computedMarker);
        return count.value * 2;
      });
      const run = effect(() => {
        seen.push(effectMarker);
        return double.value;
      });
      refs.push(new WeakRef(effectMarker), new WeakRef(computedMarker));
      release(run);
    })();
    Bun.gc(true);
    // `count` is still alive: had it kept its observers, both markers would be too.
    expect(count.peek()).toBe(1);
    expect(refs.map((ref) => ref.deref())).toEqual([undefined, undefined]);
  });

  test("a computed value nobody reads stops listening, and catches up when read again", () => {
    const count = signal(1);
    let computes = 0;
    const double = computed(() => {
      computes += 1;
      return count.value * 2;
    });
    const { run } = record(() => double.value);
    release(run);
    count.value = 2;
    count.value = 3;
    expect(computes).toBe(1);
    expect(double.value).toBe(6);
    expect(computes).toBe(2);
  });
});

describe("reactive", () => {
  test("tracks nested objects deeply, and returns the same proxy for the same object", async () => {
    const state = reactive({ user: { name: "Ada", tags: ["a"] } });
    expect(state.user).toBe(state.user);
    const { runs } = record(() => state.user.name);
    state.user.name = "Grace";
    await tick();
    expect(runs).toEqual(["Ada", "Grace"]);
    state.user = { name: "Hopper", tags: [] };
    await tick();
    expect(runs).toEqual(["Ada", "Grace", "Hopper"]);
  });

  test("arrays: push, splice, index writes, length and filtered reassignments", async () => {
    const state = reactive({ todos: [{ text: "a", done: false }] });
    const { runs } = record(() => state.todos.filter((todo) => !todo.done).length);
    state.todos.push({ text: "b", done: false });
    await tick();
    state.todos[0] = { text: "a", done: true };
    await tick();
    state.todos.splice(1, 1);
    await tick();
    state.todos = state.todos.filter((todo) => todo.done);
    await tick();
    state.todos.length = 0;
    await tick();
    state.todos.unshift({ text: "c", done: false });
    await tick();
    expect(runs).toEqual([1, 2, 1, 0, 0, 0, 1]);
  });

  test("an effect that pushes does not depend on the length it read while pushing", async () => {
    const state = reactive({ log: [] as string[], trigger: 0 });
    let runs = 0;
    effect(() => {
      runs += 1;
      if (state.trigger > 0) state.log.push("x");
    });
    state.trigger = 1;
    await tick();
    state.log.push("y");
    await tick();
    expect(runs).toBe(2);
  });

  test("shrinking an array reaches effects that read a removed index", async () => {
    const list = reactive(["a", "b", "c"]);
    const { runs } = record(() => list[2]);
    list.pop();
    await tick();
    expect(runs).toEqual(["c", undefined]);
  });

  test("adding and deleting keys reaches Object.keys, in and JSON.stringify", async () => {
    const state = reactive<Record<string, number>>({ a: 1 });
    const keys = record(() => Object.keys(state).join());
    const has = record(() => "b" in state);
    const json = record(() => JSON.stringify(state));
    state.b = 2;
    await tick();
    delete state.a;
    await tick();
    expect(keys.runs).toEqual(["a", "a,b", "b"]);
    expect(has.runs).toEqual([false, true]);
    expect(json.runs).toEqual(['{"a":1}', '{"a":1,"b":2}', '{"b":2}']);
  });

  test("JSON.stringify tracks every level, as persisted stores need", async () => {
    const store = reactive({ cart: { items: [{ id: 1, qty: 1 }] } });
    const { runs } = record(() => JSON.stringify(store));
    const first = store.cart.items[0];
    if (first !== undefined) first.qty = 2;
    await tick();
    expect(runs.at(-1)).toBe('{"cart":{"items":[{"id":1,"qty":2}]}}');
    expect(runs).toHaveLength(2);
  });

  test("values are stored raw, and searches find an object by its proxy or itself", () => {
    const item = { id: 1 };
    const state = reactive({ items: [] as { id: number }[] });
    state.items.push(item);
    const proxied = state.items[0];
    expect(proxied).not.toBe(item);
    expect(toRaw(proxied)).toBe(item);
    expect(toRaw(state).items[0]).toBe(item);
    expect(state.items.indexOf(item)).toBe(0);
    expect(state.items.includes(item)).toBe(true);
    expect(proxied !== undefined && state.items.lastIndexOf(proxied)).toBe(0);
    expect(state.items.indexOf({ id: 1 })).toBe(-1);
    // Writing a proxy stores the object behind it.
    const second = { id: 2 };
    state.items[1] = reactive(second);
    expect(toRaw(state.items)[1]).toBe(second);
  });

  test("Maps, Dates, class instances and frozen objects are left as they are", async () => {
    class Point {
      x = 1;
    }
    const frozen = Object.freeze({ a: 1 });
    const state = reactive({ when: new Date(0), point: new Point(), map: new Map<string, number>(), frozen });
    expect(toRaw(state.when)).toBe(state.when);
    expect(toRaw(state.point)).toBe(state.point);
    expect(state.frozen).toBe(frozen);
    expect(reactive(5)).toBe(5);
    expect(reactive(null)).toBe(null);
    // Assigning a new one is tracked.
    const { runs } = record(() => state.map.size);
    state.map = new Map([["a", 1]]);
    await tick();
    expect(runs).toEqual([0, 1]);
  });

  test("getters on state objects track through the proxy", async () => {
    const state = reactive({
      items: [1, 2],
      get count(): number {
        return this.items.length;
      },
    });
    const { runs } = record(() => state.count);
    state.items.push(3);
    await tick();
    expect(runs).toEqual([2, 3]);
  });

  test("sort and reverse reach readers of every index", async () => {
    const list = reactive([3, 1, 2]);
    const { runs } = record(() => list.join());
    list.sort();
    await tick();
    list.reverse();
    await tick();
    expect(runs).toEqual(["3,1,2", "1,2,3", "3,2,1"]);
  });

  test("a property that did not change schedules nothing", async () => {
    const state = reactive({ open: false });
    const { runs } = record(() => state.open);
    state.open = false;
    await tick();
    expect(runs).toEqual([false]);
  });

  test("reactive of a proxy is the proxy", () => {
    const state = reactive({ a: 1 });
    expect(reactive(state)).toBe(state);
  });
});
