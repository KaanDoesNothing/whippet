/**
 * One-paragraph messages for the ways `whippet dev` and `whippet start` most often fail to start on a newcomer's
 * machine: the port is taken (a second terminal, or another app on port 3000), or a startup check of Whippet's own
 * failed (an unset `WHIPPET_SECRET`). Without them Bun prints the error with a stack, and for a built server with
 * the minified lines of the bundle it came from (decision 0875).
 */

/** The port of an `EADDRINUSE` error from `Bun.serve`, or `null` for any other error. */
function busyPort(error: unknown): number | null {
  if (!(error instanceof Error)) return null;
  if (Reflect.get(error, "code") !== "EADDRINUSE") return null;
  const port: unknown = Reflect.get(error, "port");
  return typeof port === "number" ? port : null;
}

/**
 * The message for an error that stopped the server from starting, or `null` for an error that needs its stack:
 * a port already in use, or one of Whippet's own startup checks, whose message says everything.
 *
 * @example
 * ```ts
 * try {
 *   app.listen(3000);
 * } catch (error) {
 *   const message = startupMessage(error, "whippet start");
 *   if (message === null) throw error;
 *   console.error(message);
 * }
 * ```
 */
export function startupMessage(error: unknown, command: "whippet dev" | "whippet start"): string | null {
  const port = busyPort(error);
  if (port !== null) {
    const next = String(port + 1);
    return (
      `${command}: port ${String(port)} is already in use, probably by another server still running. ` +
      `Stop it, or pick another port: ${command} --port ${next} (or PORT=${next}).`
    );
  }
  if (error instanceof Error && error.message.startsWith("whippet: ")) {
    return `${command}: ${error.message.slice("whippet: ".length)}`;
  }
  return null;
}
