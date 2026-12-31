/** The `fetch` line (decision 0500) keeps its place among client states and is printed with its options. */
import { describe, expect, test } from "bun:test";
import { format } from "./helpers";

describe("fetch", () => {
  test("prints the name, type, URL and options with normal spacing", async () => {
    const source =
      '@client\n  state page=1\n  fetch   posts:Post[]  =  `/api/posts?page=${page}` ,  {lazy:true,pick:["id"]}\n  store cart\n\np {posts.pending}\n';
    const formatted =
      '@client\n  state page = 1\n  fetch posts: Post[] = `/api/posts?page=${page}`, { lazy: true, pick: ["id"] }\n  store cart\n\np {posts.pending}\n';
    expect(await format(source)).toBe(formatted);
    expect(await format(formatted)).toBe(formatted);
  });

  test("a line without a type or options", async () => {
    const source = '@client\n  fetch  me =  "/api/me"\n\np {me.data}\n';
    expect(await format(source)).toBe('@client\n  fetch me = "/api/me"\n\np {me.data}\n');
  });
});
