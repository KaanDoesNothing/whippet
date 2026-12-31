// What a signed-in visitor's session holds. Pages read it as `ctx.session.data` in `@route`; the accounts system
// writes it on sign-in: `userId` always, `name` from `session` in app/accounts.ts (decision 0569).
declare module "whippet-lang" {
  interface Session {
    userId: string;
    name: string;
  }
}

export {};
