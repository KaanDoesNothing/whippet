import { Elysia } from "elysia";
import { whippet } from "whippet-lang/elysia";
import Hello from "./views/Hello.whip";

const secret = Bun.env.WHIPPET_SECRET;
if (!secret) throw new Error("Set WHIPPET_SECRET to at least 32 random bytes");

new Elysia()
  .use(whippet({ secret }))
  .get("/", ({ render }) => render(Hello, { name: "Ada" }))
  .listen(3000);
