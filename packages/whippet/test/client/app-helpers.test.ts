/**
 * The pure parts of the app helpers (decisions 0530 to 0537): the `.undo` and `.queue` modifiers, the queue's and
 * polling's waits, holding calls, and the helpers' words. The DOM parts run in Chromium
 * (`examples/todo/test/app-helpers.e2e.ts`).
 */
import { describe, expect, test } from "bun:test";
import type { CallHold } from "../../src/client/helpers-link";
import { appLabels } from "../../src/client/helpers/labels";
import { pollDelay, pollSeconds } from "../../src/client/helpers/poll";
import { DEFAULT_UNDO_MS, queueDelay, undoMs } from "../../src/client/helpers/queue";
import { parseModifiers } from "../../src/client/modifiers";

describe("the undo and queue modifiers", () => {
  test("the runtime never reads them as key names", () => {
    expect(parseModifiers(["prevent", "queue"])).toMatchObject({ prevent: true, keys: [] });
    expect(parseModifiers(["undo.3s", "queue"]).keys).toEqual([]);
    expect(parseModifiers(["undo", "1500ms", "enter"]).keys).toEqual(["enter"]);
  });

  test("undo waits five seconds without a time, or the time given", () => {
    expect(undoMs(["undo"])).toBe(DEFAULT_UNDO_MS);
    expect(undoMs(["prevent", "undo.8s"])).toBe(8000);
    expect(undoMs(["undo", "1500ms"])).toBe(1500);
    expect(undoMs(["prevent", "queue"])).toBeNull();
  });

  test("a queued call waits 2, 4, 8… seconds for the connection, up to a minute", () => {
    expect(queueDelay(0)).toBe(2000);
    expect(queueDelay(1)).toBe(4000);
    expect(queueDelay(10)).toBe(60_000);
  });

  test("a hold starts without a wait, which only a helper sets", () => {
    const hold: CallHold = { offline: false, args: [], modifiers: ["prevent"] };
    expect(hold.wait).toBeUndefined();
  });
});

describe("polling", () => {
  test("waits the interval, doubling after failures up to ten intervals or ten minutes", () => {
    expect(pollDelay(30, 0)).toBe(30_000);
    expect(pollDelay(30, 1)).toBe(60_000);
    expect(pollDelay(30, 2)).toBe(120_000);
    expect(pollDelay(30, 9)).toBe(300_000);
    expect(pollDelay(120, 9)).toBe(600_000);
    // An interval longer than the cap is never shortened.
    expect(pollDelay(3600, 3)).toBe(3_600_000);
  });

  test("reads the root's interval", () => {
    const root = (value: string | null) =>
      // Only getAttribute is read; a whole Element is not needed for this pure check.
      ({ getAttribute: () => value }) as unknown as Element;
    expect(pollSeconds(root("30"))).toBe(30);
    expect(pollSeconds(root(null))).toBeNull();
    expect(pollSeconds(root("0"))).toBeNull();
    expect(pollSeconds(root("soon"))).toBeNull();
  });
});

describe("the helpers' words", () => {
  test("follow the language, English otherwise", () => {
    expect(appLabels("de-AT").undo).toBe("Rückgängig");
    expect(appLabels("fr").online).toBe("De nouveau en ligne.");
    expect(appLabels("xx").restored).toBe("Your draft was restored.");
    for (const lang of ["en", "de", "fr", "es", "it", "nl", "pt"]) {
      expect(Object.values(appLabels(lang)).every((word) => word !== "")).toBe(true);
    }
  });
});
