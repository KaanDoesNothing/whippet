// What a signed-in visitor's session holds. Pages read it as `ctx.session.data` in `@route`; the accounts system
// writes it when someone signs up or signs in: `userId` always, `name` from `session` in whippet.config.ts.
declare module "whippet-lang" {
  interface Session {
    userId: string;
    name: string;
  }
}

export {};
