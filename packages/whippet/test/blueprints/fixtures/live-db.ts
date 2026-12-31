/**
 * The data object and access switch of the live query tests (decision 0606).
 */
import { t } from "elysia";
import { defineModel } from "../../../src/data/index";
import { Forbidden } from "../../../src/server/forbidden";
import { testData } from "../../../src/test/data";

export const articles = defineModel("articles", {
  columns: { id: t.Integer(), title: t.String(), published: t.Boolean() },
});
export const secrets = defineModel("secrets", { columns: { id: t.Integer(), value: t.String() }, publish: false });

export const db = testData({ articles, secrets });

/** Who may see the list; tests take access away between renders. */
export const access = { allowed: true };

/** The guard: throws Forbidden once access is taken away. */
export function mayList(): void {
  if (!access.allowed) throw new Forbidden();
}
