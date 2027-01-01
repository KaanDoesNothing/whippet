/**
 * The issue queries against the demo data, in an in-memory database: filters, search, pages and mentions, and no
 * query per row (the N+1 check of whippet-lang/test).
 */
// First: an in-memory database, also when bun test runs from the repository root without this bunfig.toml.
import "./setup";
import "./project";
import { beforeAll, describe, expect, test } from "bun:test";
import { expectNoNPlusOne } from "whippet-lang/test";
import db from "../app/db";
import seed from "../app/db/seed";
import { listIssues, mentionedHandles, PER_PAGE, projectByKey } from "../app/issues";

let projectId = 0;

beforeAll(async () => {
  await seed(db);
  projectId = (await projectByKey("web"))?.id ?? 0;
});

describe("listIssues", () => {
  test("loads a page of issues with authors, assignees and labels without a query per row", async () => {
    const page = await expectNoNPlusOne(() => listIssues(projectId, { status: "all" }));
    expect(page.total).toBe(40);
    expect(page.rows).toHaveLength(PER_PAGE);
    expect(page.rows.every((row) => row.author !== null)).toBe(true);
    expect(page.rows.some((row) => row.labels.length > 0)).toBe(true);
  });

  test("filters by status, number, text and label, and clamps the page", async () => {
    const open = await listIssues(projectId, {});
    const closed = await listIssues(projectId, { status: "closed" });
    expect(open.total + closed.total).toBe(40);
    expect((await listIssues(projectId, { status: "all", q: "#12" })).rows.map((row) => row.number)).toEqual([12]);
    expect((await listIssues(projectId, { status: "all", q: "100%_" })).total).toBe(0);
    const labelId = open.rows.find((row) => row.labels.length > 0)?.labels[0]?.id ?? 0;
    const labelled = await listIssues(projectId, { status: "all", labelId });
    expect(labelled.rows.every((row) => row.labels.some((label) => label.id === labelId))).toBe(true);
    expect((await listIssues(projectId, { status: "all", page: 99 })).page).toBe(2);
  });
});

test("mentions are @ and the start of an email address, once each, never inside an address", () => {
  expect(mentionedHandles("@ada and @Grace, again @ada. mail me@example.com")).toEqual(["ada", "grace"]);
});
