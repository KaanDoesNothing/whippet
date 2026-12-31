/** Loads for the report page (decision 0775): figures that take a while, and a load that fails. */

/** The figures after `ms` milliseconds; the last line names the delay, so a test can tell two loads apart. */
export async function slowFigures(ms: number): Promise<string[]> {
  await Bun.sleep(ms);
  return ["Visitors: 1,204", "Sign-ups: 37", `Took ${String(ms)} ms`];
}

/** Fails after `ms` milliseconds, as an unavailable service would. */
export async function failingFigures(ms: number): Promise<string[]> {
  await Bun.sleep(ms);
  throw new Error("the analytics service is down");
}

/** Two chapter titles after `ms` milliseconds. */
export async function slowChapters(ms: number): Promise<string[]> {
  await Bun.sleep(ms);
  return ["Chapter one", "Chapter two"];
}
