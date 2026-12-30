import { Elysia } from "elysia";
import { whippet } from "whippet-lang/elysia";
import Greeting from "./views/Greeting.whip";

new Elysia()
  .use(whippet({ secret: Bun.env.WHIPPET_SECRET! }))
  // tsc reports TS2561 here: 'nmae' does not exist in the props. Did you mean to write 'name'?
  .get("/", ({ render }) => render(Greeting, { nmae: "Ada" }));
