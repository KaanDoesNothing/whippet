import { describe, expect, test } from "bun:test";
import { generate } from "../../src/compiler/codegen";
import { login, loginHtml } from "./fixtures";
import { renderFile } from "./load";

const OPTIONS = { name: "Login", id: "examples/admin/views/Login", filename: "Login.whip", dev: false };

describe("Login.whip", () => {
  test("generated module matches the snapshot", () => {
    expect(generate(login, OPTIONS)).toMatchSnapshot();
  });

  test("renders without an error", async () => {
    expect(await renderFile(login, { error: null }, "Login")).toBe(loginHtml(""));
  });

  test("renders the error escaped as text", async () => {
    const html = await renderFile(login, { error: '<b>Wrong</b> & "bad"' }, "Login");
    expect(html).toBe(loginHtml(`<p class="error" role="alert">&lt;b&gt;Wrong&lt;/b&gt; &amp; &quot;bad&quot;</p>`));
  });
});
