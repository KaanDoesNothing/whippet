import { rules } from "../src";
import { whipTester } from "./rule-tester";

whipTester().run("prefer-class-shorthand", rules["prefer-class-shorthand"], {
  valid: [".card", 'div(class="card {extra}")', 'div(class="md:flex")', 'div(class="")', "div(class={classes})"],
  invalid: [
    {
      code: 'div(class="card big") Hi',
      output: "div.card.big Hi",
      errors: [{ messageId: "shorthand", data: { shorthand: ".card.big" }, column: 5 }],
    },
    {
      code: 'a.link(href="/" class="nav")',
      output: 'a.link.nav(href="/")',
      errors: [{ messageId: "shorthand" }],
    },
    {
      code: 'a(class="nav" href="/")',
      output: 'a.nav(href="/")',
      errors: [{ messageId: "shorthand" }],
    },
  ],
});
