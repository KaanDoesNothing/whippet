/**
 * A slow check for the status page, which streams (decision 0741): the page shows at once and the result follows.
 * The delay stands in for a slow service; the e2e test measures the page against it.
 */

/** How long the check takes, in milliseconds. */
export const CHECK_DELAY = 600;

/** One checked service. */
export interface Service {
  readonly name: string;
  readonly up: boolean;
}

/**
 * Checks the services after {@link CHECK_DELAY} milliseconds.
 *
 * @example
 * ```ts
 * const services = await checkServices();
 * ```
 */
export function checkServices(): Promise<readonly Service[]> {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve([
        { name: "Database", up: true },
        { name: "Email", up: true },
        { name: "Search", up: true },
      ]);
    }, CHECK_DELAY);
  });
}
