/** A `@route` load that throws, for the error page in the request's locale. */
export function fail(): string {
  throw new Error("The page fails on purpose.");
}
