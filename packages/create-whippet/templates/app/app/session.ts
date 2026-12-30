// What a signed-in visitor's session holds. Pages read it as `ctx.session.data` in `@route`; app/server.ts writes
// it with `session.set()` when someone signs up or signs in.
declare module "whippet-lang" {
  interface Session {
    userId: number;
    name: string;
  }
}

export {};
