import { rules } from "../src";
import { whipTester } from "./rule-tester";

whipTester().run("no-duplicate-attributes", rules["no-duplicate-attributes"], {
  valid: [
    'a(href="/" title="Home") Home',
    'input(type="text" {...rest} name="x")',
    'button(type="button" on:click={a()} on:click.once={b()}) Go',
    ".card(.active={on} .hidden={off})",
    'Card(title="a" Title="b")',
  ],
  invalid: [
    {
      code: 'a(href="/a" title="A" href="/b") A',
      output: 'a(href="/a" title="A") A',
      errors: [{ messageId: "duplicate", data: { name: "href" }, line: 1, column: 23, endColumn: 32 }],
    },
    {
      code: 'a(HREF="/a" href="/b") A',
      output: 'a(HREF="/a") A',
      errors: [{ messageId: "duplicate", data: { name: "href" } }],
    },
    {
      code: '#main(id="x" role="main")',
      output: '#main(role="main")',
      errors: [{ messageId: "duplicateId", data: { id: "main" } }],
    },
    {
      code: '#main(id="x")',
      output: null,
      errors: [{ messageId: "duplicateId" }],
    },
    {
      code: ".card(.on={a} .on={b})",
      output: ".card(.on={a})",
      errors: [{ messageId: "duplicate", data: { name: ".on" } }],
    },
    {
      code: 'p(style:color="red" style:COLOR="blue")',
      output: 'p(style:color="red")',
      errors: [{ messageId: "duplicate", data: { name: "style:color" } }],
    },
    {
      code: "input(bind:value={a} bind:value={b})",
      output: "input(bind:value={a})",
      errors: [{ messageId: "duplicate", data: { name: "bind:value" } }],
    },
    {
      code: 'Card(\n  title="a"\n  title="b"\n)',
      output: 'Card(\n  title="a"\n)',
      errors: [{ messageId: "duplicate", data: { name: "title" }, line: 3 }],
    },
  ],
});
