/**
 * The N+1 check in development (decision 0751): each pattern becomes one warning in the dev log and a row of the
 * DevTools Data tab, whose section only `whippet dev` registers.
 */
import { registerDevtoolsSection } from "../devtools/sections";
import { logger } from "../log/index";
import { DEFAULT_THRESHOLD, problemText } from "./checks";
import { watchQueries, type QueryProblem } from "./scope";

/** Problems the Data tab lists, newest last. */
const SHOWN = 50;
const recent: QueryProblem[] = [];

/**
 * Turns the N+1 check on for every request of this process (or off with `false`): warnings go to the app's logger
 * and the last 50 problems to the Data tab.
 *
 * @example
 * ```ts
 * if (!production) watchQueriesInDevelopment(true);
 * ```
 */
export function watchQueriesInDevelopment(on: boolean): void {
  recent.length = 0;
  if (!on) {
    watchQueries(null);
    return;
  }
  watchQueries({
    threshold: DEFAULT_THRESHOLD,
    report(problem) {
      logger().warn(problemText(problem), { statement: problem.statement, suggestion: problem.suggestion });
      recent.push(problem);
      if (recent.length > SHOWN) recent.shift();
    },
  });
}

/**
 * The problems found lately, newest first.
 *
 * @example
 * ```ts
 * recentQueryProblems()[0]?.suggestion; // 'db.users.with("posts")'
 * ```
 */
export function recentQueryProblems(): readonly QueryProblem[] {
  return [...recent].reverse();
}

/**
 * Registers the `data` section of the DevTools: the N+1 patterns found lately.
 *
 * @example
 * ```ts
 * registerDataSection();
 * ```
 */
export function registerDataSection(): void {
  registerDevtoolsSection("data", {
    data: () => ({ threshold: DEFAULT_THRESHOLD, problems: recentQueryProblems() }),
    act(message) {
      if (message.action !== "clear")
        return Promise.reject(new TypeError('Send { section: "data", action: "clear" }.'));
      recent.length = 0;
      return Promise.resolve({ ok: true });
    },
  });
}
