/**
 * `whippet check` for `fetch` lines (decision 0500): the URL is text or a URL, the options are `FetchOptions` of the
 * data's type, and the result is typed by the line's annotation.
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { typeProblems, TYPE_CHECK_TIMEOUT } from "../check/helpers";

setDefaultTimeout(TYPE_CHECK_TIMEOUT);

describe("fetch lines in whippet check", () => {
  test("the result is typed by the annotation", () => {
    expect(
      typeProblems(
        '@client\n  fetch posts: { id: number }[] = "/api/posts", { default: [] }\n\n' +
          "@for post in posts.data ?? []\n  p {post.title}\n",
      ),
    ).toEqual(["WHIP5001 5:11 Property 'title' does not exist on type '{ id: number; }'. (TS2339)"]);
  });

  test("the URL must be text and the default must fit the type", () => {
    expect(typeProblems("@client\n  fetch a: number = 42\n\np {a.pending}\n")).toEqual([
      "WHIP5001 2:21 Type 'number' is not assignable to type 'string | URL'. (TS2322)",
    ]);
    const found = typeProblems('@client\n  fetch a: number = "/a", { default: "none" }\n\np {a.pending}\n');
    expect(found).toHaveLength(1);
    expect(found[0]).toStartWith("WHIP5001 2:25");
    expect(found[0]).toContain("Type 'string' is not assignable to type 'number'.");
  });

  test("timeout is seconds or a duration string (decision 0816)", () => {
    expect(typeProblems('@client\n  fetch a = "/a", { timeout: "30s" }\n\np {a.pending}\n')).toEqual([]);
    const found = typeProblems('@client\n  fetch a = "/a", { timeout: "soon" }\n\np {a.pending}\n');
    expect(found).toHaveLength(1);
    expect(found[0]).toStartWith("WHIP5001 2:17");
    expect(found[0]).toContain("The types of 'timeout' are incompatible");
  });

  test("a well-typed line has no problems", () => {
    expect(
      typeProblems(
        '@client\n  state page = 1\n  fetch posts: string[] = `/api/posts?page=${page}`, { lazy: true, pick: ["a"] }\n\n' +
          "@if posts.error\n  p {posts.error.message}\nbutton(on:click={posts.refresh()}) Again\n",
      ),
    ).toEqual([]);
  });
});
