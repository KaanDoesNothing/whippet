/**
 * `$event.currentTarget` in a handler is the element its `on:` attribute is written on, though the listener sits
 * on the root (decision 0592). The delegation itself runs in Chromium (`examples/todo/test/client.e2e.ts`).
 */
import { describe, expect, test } from "bun:test";
import { withCurrentTarget } from "../../src/client/handlers";

// Bun has `Event` and `EventTarget` but no DOM elements; the helper only hands the element back, never reads it.
const button = { tagName: "BUTTON" } as unknown as Element;

describe("withCurrentTarget", () => {
  test("reads the element during the handler and the listener's own target before and after", () => {
    const root = new EventTarget();
    const seen: unknown[] = [];
    root.addEventListener("click", (event) => {
      seen.push(event.currentTarget);
      withCurrentTarget(event, button, () => seen.push(event.currentTarget));
      seen.push(event.currentTarget);
    });
    root.dispatchEvent(new Event("click"));
    expect(seen).toEqual([root, button, root]);
  });

  test("restores the target when the handler throws", () => {
    const event = new Event("click");
    expect(() => {
      withCurrentTarget(event, button, () => {
        throw new Error("handler failed");
      });
    }).toThrow("handler failed");
    expect(event.currentTarget).toBeNull();
    expect(Object.hasOwn(event, "currentTarget")).toBe(false);
  });

  test("an event that cannot take the property still runs the handler", () => {
    const event = Object.freeze(new Event("click"));
    let ran = false;
    withCurrentTarget(event, button, () => {
      ran = true;
    });
    expect(ran).toBe(true);
  });
});
