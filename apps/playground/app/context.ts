/**
 * What every request of the playground knows: the visitor's address, which the rate limit counts by.
 */
declare module "whippet-lang" {
  interface Context {
    /** The client's IP address as the server saw it, or `"unknown"`. */
    ip: string;
  }
}

export {};
