// What a signed-in visitor's session holds. Pages read it as `ctx.session.data` in `@route`.
declare module "whippet-lang" {
  interface Session {
    name: string;
  }
}

export {};
