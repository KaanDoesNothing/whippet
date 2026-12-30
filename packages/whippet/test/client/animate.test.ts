/**
 * The pure parts of animations (decisions 0350 to 0353): the attributes the browser reads, the keyframes of the
 * built-ins, the timing of class-based transitions on a fake clock, and `defineTransition`. What plays in a page
 * runs in Chromium (`examples/animations/test/animations.e2e.ts`).
 */
import { describe, expect, test } from "bun:test";
import { keyframesFor } from "../../src/client/animate/builtins";
import { createEnding, GRACE_MS, longestTime, type Clock } from "../../src/client/animate/css";
import { DEFAULT_EASING, flipDuration, parseFlip, parseSpec, timingOf } from "../../src/client/animate/spec";
import { defineTransition } from "../../src/client/store";

const none = () => undefined;

describe("parseSpec", () => {
  test("a built-in, with JSON options or options from a function", () => {
    expect(parseSpec('["fade"]', none)).toEqual({
      kind: "builtin",
      name: "fade",
      options: {},
      timing: { duration: 200, delay: 0, easing: DEFAULT_EASING },
      keep: false,
    });
    expect(parseSpec('["fly",{"y":16,"duration":300,"reducedMotion":"keep"}]', none)).toMatchObject({
      name: "fly",
      options: { y: 16 },
      timing: { duration: 300 },
      keep: true,
    });
    const asked: number[] = [];
    const spec = parseSpec('["scale",3]', (index) => {
      asked.push(index);
      return { start: 0.5, easing: "linear" };
    });
    expect(asked).toEqual([3]);
    expect(spec).toMatchObject({ name: "scale", options: { start: 0.5 }, timing: { easing: "linear" } });
  });

  test("css and use", () => {
    expect(parseSpec('["css","toast"]', none)).toEqual({ kind: "css", prefix: "toast" });
    expect(parseSpec('["use",{"keyframes":[{"opacity":0},{}],"delay":50}]', none)).toEqual({
      kind: "use",
      keyframes: [{ opacity: 0 }, {}],
      timing: { duration: 200, delay: 50, easing: DEFAULT_EASING },
      keep: false,
    });
  });

  test("anything malformed is no transition, and bad options fall back to the defaults", () => {
    for (const text of [null, "", "nope", "{}", '["spin"]', '["css","a b"]', '["css",1]', '["use",{}]', '["use",1]']) {
      expect(parseSpec(text, none)).toBeNull();
    }
    expect(parseSpec('["fade",-1]', () => "not options")).toMatchObject({ options: {} });
    expect(timingOf({ duration: -5, delay: Number.NaN, easing: " " })).toEqual({
      duration: 200,
      delay: 0,
      easing: DEFAULT_EASING,
    });
  });
});

describe("animate:flip", () => {
  test("options, and a duration that grows with the distance", () => {
    expect(parseFlip("{}", none)).toEqual({ duration: null, delay: 0, easing: DEFAULT_EASING });
    expect(parseFlip('{"duration":150,"easing":"linear"}', none)).toEqual({
      duration: 150,
      delay: 0,
      easing: "linear",
    });
    expect(parseFlip("2", () => ({ delay: 30 }))).toEqual({ duration: null, delay: 30, easing: DEFAULT_EASING });
    expect(flipDuration(4)).toBe(240);
    expect(flipDuration(10_000)).toBe(400);
    expect(flipDuration(-1)).toBe(0);
  });
});

describe("keyframesFor", () => {
  const style =
    (values: Record<string, string>) =>
    (property: string): string =>
      values[property] ?? "";

  test("fade ends at the element's own opacity", () => {
    expect(keyframesFor("fade", {}, style({ opacity: "0.8" }))).toEqual([{ opacity: "0" }, { opacity: "0.8" }]);
  });

  test("scale and fly add to the element's own transform", () => {
    expect(keyframesFor("scale", {}, style({ opacity: "1", transform: "none" }))).toEqual([
      { opacity: "0", transform: "scale(0.95)" },
      { opacity: "1", transform: "none" },
    ]);
    expect(
      keyframesFor("fly", { x: "1rem", opacity: 0.5 }, style({ opacity: "1", transform: "matrix(1, 0, 0, 1, 4, 0)" })),
    ).toEqual([
      { opacity: "0.5", transform: "matrix(1, 0, 0, 1, 4, 0) translate(1rem, 0px)" },
      { opacity: "1", transform: "matrix(1, 0, 0, 1, 4, 0)" },
    ]);
    expect(keyframesFor("fly", {}, style({}))[0]).toMatchObject({ transform: "translate(0px, 8px)" });
  });

  test("slide opens the size, padding, margin and border of its axis, clipped", () => {
    const [from, to] = keyframesFor("slide", {}, style({ height: "40px", "padding-top": "8px" }));
    expect(from).toMatchObject({ overflow: "hidden", height: "0px", paddingTop: "0px", marginBottom: "0px" });
    expect(to).toMatchObject({ overflow: "hidden", height: "40px", paddingTop: "8px", borderTopWidth: "0px" });
    expect(Object.keys(keyframesFor("slide", { axis: "x" }, style({}))[0] ?? {})).toContain("width");
  });

  test("blur keeps the element's own filter", () => {
    expect(keyframesFor("blur", { amount: 2 }, style({ opacity: "1", filter: "grayscale(1)" }))).toEqual([
      { opacity: "0", filter: "grayscale(1) blur(2px)" },
      { opacity: "1", filter: "grayscale(1)" },
    ]);
  });
});

describe("class-based timing", () => {
  test("the longest delay plus duration of CSS time lists", () => {
    expect(longestTime("0.3s, 100ms", "0s")).toBe(300);
    expect(longestTime("200ms", "50ms, 400ms")).toBe(600);
    expect(longestTime("0s", "0s")).toBe(0);
    expect(longestTime("nonsense", "")).toBe(0);
  });

  /** A clock whose time moves only when the test says so. */
  function fakeClock(): Clock & { advance(ms: number): void } {
    let now = 0;
    let next = 1;
    const timers = new Map<number, { at: number; run: () => void }>();
    return {
      now: () => now,
      set: (run, ms) => {
        timers.set(next, { at: now + ms, run });
        return next++;
      },
      clear: (id) => {
        timers.delete(id);
      },
      advance(ms) {
        now += ms;
        for (const [id, timer] of [...timers]) {
          if (timer.at <= now) {
            timers.delete(id);
            timer.run();
          }
        }
      },
    };
  }

  test("ends at the longest property's end event, once", () => {
    const clock = fakeClock();
    let ended = 0;
    const ending = createEnding(300, () => (ended += 1), clock);
    clock.advance(100);
    ending.event(); // a shorter property ended
    expect(ended).toBe(0);
    clock.advance(200);
    ending.event();
    ending.event();
    expect(ended).toBe(1);
    clock.advance(1000);
    expect(ended).toBe(1);
  });

  test("ends on the timer when no event comes, and never after a cancel", () => {
    const clock = fakeClock();
    let ended = 0;
    createEnding(300, () => (ended += 1), clock);
    clock.advance(300 + GRACE_MS - 1);
    expect(ended).toBe(0);
    clock.advance(1);
    expect(ended).toBe(1);

    const cancelled = createEnding(300, () => (ended += 1), clock);
    cancelled.cancel();
    clock.advance(1000);
    cancelled.event();
    expect(ended).toBe(1);
  });
});

describe("defineTransition", () => {
  test("copies and freezes the definition, which the server writes as JSON", () => {
    const keyframes = [{ opacity: 0 }, { opacity: 1 }];
    const swing = defineTransition({ keyframes, duration: 300 });
    keyframes.push({ opacity: 0.5 });
    expect(JSON.parse(JSON.stringify(swing))).toEqual({ keyframes: [{ opacity: 0 }, { opacity: 1 }], duration: 300 });
    expect(Object.isFrozen(swing.keyframes)).toBe(true);
  });

  test("refuses anything that is not JSON data", () => {
    // Deliberately wrong at runtime: TypeScript would refuse these in a typed module.
    const bad: unknown[] = [
      {},
      { keyframes: 1 },
      { keyframes: [], easing: () => "linear" },
      { keyframes: [new Date()] },
    ];
    for (const definition of bad) {
      expect(() => defineTransition(definition as Parameters<typeof defineTransition>[0])).toThrow(TypeError);
    }
  });
});
