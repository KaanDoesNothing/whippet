/**
 * The browser runtime's pure parts: modifiers, markup attributes and the answers of the action endpoint. The DOM
 * parts run in Chromium (`examples/todo/test/*.e2e.ts`).
 */
import { describe, expect, test } from "bun:test";
import { parseBindings, parseHandlers, parsePending, pendingValue } from "../../src/client/markup";
import { DEFAULT_WAIT_MS, matchesKeys, parseModifiers, timed, type Clock } from "../../src/client/modifiers";
import { readOutcome, redirectTarget } from "../../src/client/protocol";

const key = (name: string, held: Partial<Record<"ctrlKey" | "shiftKey" | "altKey" | "metaKey", boolean>> = {}) => ({
  key: name,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  metaKey: false,
  ...held,
});

describe("parseModifiers", () => {
  test("flags, timings joined or separate, and key names", () => {
    expect(parseModifiers(["prevent", "stop", "once", "self", "window"])).toMatchObject({
      prevent: true,
      stop: true,
      once: true,
      self: true,
      window: true,
      debounce: null,
      throttle: null,
      keys: [],
    });
    expect(parseModifiers(["debounce.300ms"]).debounce).toBe(300);
    expect(parseModifiers(["debounce", "2s"]).debounce).toBe(2000);
    expect(parseModifiers(["throttle.500ms"]).throttle).toBe(500);
    expect(parseModifiers(["debounce"]).debounce).toBe(DEFAULT_WAIT_MS);
    expect(parseModifiers(["throttle", "enter"])).toMatchObject({ throttle: DEFAULT_WAIT_MS, keys: ["enter"] });
    expect(parseModifiers(["Ctrl", "Enter"]).keys).toEqual(["ctrl", "enter"]);
  });
});

describe("matchesKeys", () => {
  test("names in kebab case, aliases and system keys", () => {
    expect(matchesKeys([], key("x"))).toBe(true);
    expect(matchesKeys(["enter"], key("Enter"))).toBe(true);
    expect(matchesKeys(["enter"], key("a"))).toBe(false);
    expect(matchesKeys(["arrow-down"], key("ArrowDown"))).toBe(true);
    expect(matchesKeys(["down"], key("ArrowDown"))).toBe(true);
    expect(matchesKeys(["esc"], key("Escape"))).toBe(true);
    expect(matchesKeys(["space"], key(" "))).toBe(true);
    expect(matchesKeys(["ctrl", "s"], key("s", { ctrlKey: true }))).toBe(true);
    expect(matchesKeys(["ctrl", "s"], key("s"))).toBe(false);
    expect(matchesKeys(["shift"], key("x", { shiftKey: true }))).toBe(true);
    expect(matchesKeys(["cmd"], key("x"))).toBe(false);
  });
});

/** A clock the test advances by hand. */
function fakeClock(): Clock & { advance(ms: number): void } {
  let now = 0;
  let timers: { at: number; run: () => void }[] = [];
  return {
    now: () => now,
    later(run, ms) {
      const timer = { at: now + ms, run };
      timers.push(timer);
      return () => {
        timers = timers.filter((item) => item !== timer);
      };
    },
    advance(ms) {
      now += ms;
      const due = timers.filter((timer) => timer.at <= now);
      timers = timers.filter((timer) => timer.at > now);
      for (const timer of due) timer.run();
    },
  };
}

describe("timed", () => {
  test("debounce runs once after the calls stop", () => {
    const clock = fakeClock();
    let runs = 0;
    const call = timed(() => (runs += 1), { debounce: 100, throttle: null }, clock);
    call();
    clock.advance(60);
    call();
    clock.advance(60);
    expect(runs).toBe(0);
    clock.advance(40);
    expect(runs).toBe(1);
  });

  test("throttle runs the first call at once and at most once per interval", () => {
    const clock = fakeClock();
    let runs = 0;
    const call = timed(() => (runs += 1), { debounce: null, throttle: 100 }, clock);
    call();
    call();
    expect(runs).toBe(1);
    clock.advance(100);
    call();
    expect(runs).toBe(2);
  });

  test("without timing the function is returned as is", () => {
    const run = () => undefined;
    expect(timed(run, { debounce: null, throttle: null })).toBe(run);
  });
});

describe("markup", () => {
  test("parseHandlers keeps well-formed entries only", () => {
    const json = JSON.stringify([
      { event: "click", modifiers: ["prevent"], action: "remove", args: [3] },
      { event: "click", modifiers: [], action: "constructor()", args: [] },
      { event: "<x>", modifiers: [], action: "add", args: [] },
      { event: "input", modifiers: [1, "debounce.300ms"], action: "filter" },
      "nonsense",
    ]);
    expect(parseHandlers(json)).toEqual([
      { event: "click", modifiers: ["prevent"], action: "remove", args: [3] },
      { event: "input", modifiers: ["debounce.300ms"], action: "filter", args: [] },
    ]);
    expect(parseHandlers(null)).toEqual([]);
    expect(parseHandlers("{not json")).toEqual([]);
    expect(parseHandlers('{"event":"click"}')).toEqual([]);
  });

  test("parseHandlers reads bindings and the roots a forwarded handler skips (decision 0671)", () => {
    const json = JSON.stringify([
      { event: "openchange", modifiers: [], bind: "open", up: 1 },
      { event: "valuechange", modifiers: [], fn: 2, up: 0 },
      { event: "x", modifiers: [], bind: "a b" },
    ]);
    expect(parseHandlers(json)).toEqual([
      { event: "openchange", modifiers: [], bind: "open", up: 1 },
      { event: "valuechange", modifiers: [], fn: 2 },
    ]);
  });

  test("parseBindings reads value and checked with dotted paths", () => {
    expect(parseBindings("value:q")).toEqual([{ property: "value", path: "q" }]);
    expect(parseBindings("value:form.name; checked:agree")).toEqual([
      { property: "value", path: "form.name" },
      { property: "checked", path: "agree" },
    ]);
    expect(parseBindings("innerHTML:q;value:a..b;value:")).toEqual([]);
    expect(parseBindings(null)).toEqual([]);
  });

  test("parsePending reads named and any-action entries, never event handler attributes", () => {
    expect(parsePending("disabled:save;aria-busy:")).toEqual([
      { attribute: "disabled", action: "save" },
      { attribute: "aria-busy", action: null },
    ]);
    expect(parsePending("disabled:add aria-busy:")).toEqual([
      { attribute: "disabled", action: "add" },
      { attribute: "aria-busy", action: null },
    ]);
    expect(parsePending("onclick:save;disabled:bad-name;x")).toEqual([{ attribute: "x", action: null }]);
  });

  test("pendingValue writes booleans like the server", () => {
    expect(pendingValue("disabled", true)).toBe("");
    expect(pendingValue("disabled", false)).toBeNull();
    expect(pendingValue("aria-busy", false)).toBe("false");
    expect(pendingValue("data-pending", true)).toBe("true");
  });
});

describe("protocol", () => {
  test("readOutcome maps every answer of the contract", () => {
    expect(readOutcome(200, { html: "<p>", snapshot: "s", events: [{ name: "saved", detail: 1 }, { x: 1 }] })).toEqual({
      kind: "update",
      html: "<p>",
      snapshot: "s",
      events: [{ name: "saved", detail: 1 }],
    });
    expect(readOutcome(200, { html: "", snapshot: "s" })).toMatchObject({ kind: "update", events: [] });
    expect(readOutcome(200, { redirect: "/login" })).toEqual({ kind: "redirect", location: "/login" });
    expect(readOutcome(409, { reload: true })).toEqual({ kind: "reload" });
    // The snapshot belongs to another session: a fresh page (decision 0190).
    expect(readOutcome(403, { error: "Forbidden." })).toEqual({ kind: "reload" });
    expect(readOutcome(422, { error: "Invalid input." })).toEqual({
      kind: "error",
      status: 422,
      message: "Invalid input.",
    });
    expect(readOutcome(200, "<html>")).toEqual({ kind: "error", status: 200, message: null });
    expect(readOutcome(502, null)).toEqual({ kind: "error", status: 502, message: null });
  });

  test("redirectTarget allows http(s) only", () => {
    expect(redirectTarget("/login", "https://app.example/todos")).toBe("https://app.example/login");
    expect(redirectTarget("https://other.example/", "https://app.example/")).toBe("https://other.example/");
    expect(redirectTarget("javascript:alert(1)", "https://app.example/")).toBeNull();
    expect(redirectTarget("data:text/html,x", "https://app.example/")).toBeNull();
    expect(redirectTarget("http://[bad", "https://app.example/")).toBeNull();
    // The server's allow-list applies first: control characters cannot hide a scheme.
    expect(redirectTarget("java\tscript:alert(1)", "https://app.example/")).toBeNull();
    expect(redirectTarget(" vbscript:x", "https://app.example/")).toBeNull();
  });
});
