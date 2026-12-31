/**
 * `whippet-lang/test` (decisions 0442 and 0443): helpers for `bun test`. Render one component, build the app in
 * memory with a visitor's cookies, sign the visitor in, and call actions of live components through the real
 * endpoint. Run tests with the `.whip` loader preloaded (`preload` in `bunfig.toml`).
 *
 * @example
 * ```ts
 * import { callAction, createTestApp, renderComponent, signIn } from "whippet-lang/test";
 * ```
 */
export { renderComponent, testContext, TEST_SECRET } from "./render";
export type { RenderComponentOptions, RenderedComponent } from "./render";
export { createCookieJar, createTestApp, signIn, signOut, TEST_SESSION_PATH } from "./app";
export type { CookieJar, TestApp, TestAppOptions } from "./app";
export { callAction } from "./action";
export type { ActionResult, ActionTarget, CallActionOptions } from "./action";
export { queryHtml } from "./query";
export { expectNoNPlusOne, testData } from "./data";
export type { NoNPlusOneOptions } from "./data";
export type { FoundElement, QueryableHtml } from "./query";
// Background jobs (decision 0574): run what a test queued, without workers.
export { runJobs, type RunJobsResult } from "../jobs/worker";
export { setJobsClock } from "../jobs/enqueue";
