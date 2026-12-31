// What a session holds. Keep it small: ids, not whole records.
declare module "whippet-lang" {
  interface Session {
    userId: number;
  }
}

export {};
