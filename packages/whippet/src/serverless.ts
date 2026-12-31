/**
 * Whether the app runs as a serverless function, such as the Vercel function of `whippet build --preset vercel`
 * (decision 0780). Such an app never listens: the platform hands it one request at a time, so it is ready as soon as
 * it exists, and work that needs a process that stays up (the scheduler, job workers) is left to the platform.
 */

/** Set to `1` by the function before the app is created. */
export const SERVERLESS_ENV = "WHIPPET_SERVERLESS";

/**
 * Whether `env` says the app runs as a function.
 *
 * @example
 * ```ts
 * isServerless({ WHIPPET_SERVERLESS: "1" }); // true
 * ```
 */
export function isServerless(env: Readonly<Record<string, string | undefined>>): boolean {
  return env[SERVERLESS_ENV] === "1";
}
