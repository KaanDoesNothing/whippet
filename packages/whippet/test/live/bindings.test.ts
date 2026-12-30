/**
 * `applyBindings` on its own: only the paths the template binds (decision 0320), walking into nullable objects
 * such as the admin example's `form` (decision 0321).
 */
import { describe, expect, test } from "bun:test";
import { t } from "elysia";
import { applyBindings } from "../../src/live/bindings";
import { propertySchema } from "../../src/live/schema";
import type { LiveDefinition } from "../../src/live/types";

const form = t.Nullable(
  t.Object({ id: t.Nullable(t.Integer()), name: t.String({ maxLength: 10 }), role: t.UnionEnum(["a", "b"]) }),
);
// Only `state` and `bindings` are read by applyBindings; nothing here is ever run.
const definition = {
  state: { q: t.String(), form, page: null },
  bindings: ["form.name", "form.role", "q"],
} as unknown as LiveDefinition;
const open = { q: "", form: { id: 7, name: "Ada", role: "a" }, page: 1 };

describe("applyBindings", () => {
  test("a bound path into a nullable object is applied and the whole value checked", () => {
    expect(applyBindings(definition, open, { "form.name": "Grace", "form.role": "b" })).toEqual({
      ok: true,
      state: { q: "", form: { id: 7, name: "Grace", role: "b" }, page: 1 },
    });
    expect(applyBindings(definition, open, { "form.name": "x".repeat(11) })).toMatchObject({ ok: false, status: 422 });
    expect(applyBindings(definition, open, { "form.role": "c" })).toMatchObject({ ok: false, status: 422 });
  });

  test("while the object is null, a path into it is refused", () => {
    expect(applyBindings(definition, { ...open, form: null }, { "form.name": "x" })).toMatchObject({
      ok: false,
      status: 422,
    });
  });

  test.each([{ "form.id": 8 }, { "form.id": null }, { form: { id: 8, name: "Ada", role: "a" } }, { page: 2 }])(
    "a path the template does not bind is refused, even when its schema allows the value: %p",
    (bindings) => {
      expect(applyBindings(definition, open, bindings)).toMatchObject({ ok: false, status: 400 });
    },
  );

  test("the state passed in is never changed", () => {
    const state = structuredClone(open);
    applyBindings(definition, state, { "form.name": "Grace" });
    expect(state).toEqual(open);
  });
});

describe("propertySchema", () => {
  test("walks into an object, alone or in a union with null or undefined only", () => {
    expect(propertySchema(t.Object({ a: t.String() }), "a")).toBeDefined();
    expect(propertySchema(t.Nullable(t.Object({ a: t.String() })), "a")).toBeDefined();
    expect(propertySchema(t.Optional(t.Object({ a: t.String() })), "a")).toBeDefined();
    expect(propertySchema(t.Union([t.Object({ a: t.String() }), t.Undefined()]), "a")).toBeDefined();
  });

  test("never into other unions, other kinds or undeclared keys", () => {
    expect(propertySchema(t.Union([t.Object({ a: t.String() }), t.Object({ a: t.Number() })]), "a")).toBeUndefined();
    expect(propertySchema(t.Union([t.Object({ a: t.String() }), t.String()]), "a")).toBeUndefined();
    expect(propertySchema(t.Nullable(t.Object({ a: t.String() })), "__proto__")).toBeUndefined();
    expect(propertySchema(t.String(), "length")).toBeUndefined();
    expect(propertySchema(t.Union([t.Null()]), "a")).toBeUndefined();
  });
});
