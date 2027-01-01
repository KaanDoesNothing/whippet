import { Elysia } from "elysia";
import { whippet } from "whippet-lang/elysia";
import Greeting from "./views/Greeting.whip";

new Elysia()
  .use(whippet({ secret: Bun.env.WHIPPET_SECRET! }))
  // @ts-expect-error tsc reports TS2353 here: 'nmae' does not exist in the props of Greeting.
  .get("/", ({ render }) => render(Greeting, { nmae: "Ada" }));
