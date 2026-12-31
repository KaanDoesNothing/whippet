/**
 * `@await` from parsing to rendering, `defer()`, the stream registry, `Link` headers and compression of streamed
 * bodies (decisions 0740 to 0742).
 */
import { describe, expect, test } from "bun:test";
import { brotliDecompressSync, gunzipSync, zstdDecompressSync } from "node:zlib";
import { compile } from "../../src/compiler/index";
import { shadow } from "../../src/compiler/shadow";
import { parse } from "../../src/compiler/parser";
import { defer, isDeferred } from "../../src/index";
import { awaitBlock, DEFER_ERROR } from "../../src/server/defer";
import { compressPieces, compressResponse } from "../../src/server/compress";
import { renderPageOutput, renderWithHead, head, streamRegistry, type PageStyles } from "../../src/server/head";
import { fetchData, latePayload, withFetchScope } from "../../src/server/fetch";
import {
  SHELL_END,
  chunkHtml,
  linkHeader,
  markStreamed,
  mayStream,
  streamBody,
  streamCollector,
} from "../../src/server/stream";
import { streamScript } from "../../src/server/stream-script";
import { errors, first } from "../parser/helpers";
import { writeModule } from "../codegen/load";

describe("parsing @await", () => {
  test("a plain name, its branches and `as`", () => {
    const node = first("@await posts\n  p {posts}\n@pending\n  p Wait\n@catch error\n  p {error}", "Await");
    expect([node.value.code, node.name, node.children.length, node.pending?.length, node.catch?.error]).toEqual([
      "posts",
      "posts",
      1,
      1,
      "error",
    ]);
    const named = first("@await page.posts as list\n  p {list}\n@catch\n  p Failed", "Await");
    expect([named.value.code, named.name, named.pending, named.catch?.error]).toEqual([
      "page.posts",
      "list",
      null,
      null,
    ]);
  });

  test("errors", () => {
    expect(errors("@await\n  p")).toEqual(["WHIP2010 1:1"]);
    expect(errors("@await a.b\n  p")).toEqual(["WHIP2006 1:8"]);
    expect(errors("@await a as\n  p")).toEqual(["WHIP2006 1:10"]);
    expect(errors("@await a as b c\n  p")).toEqual(["WHIP2006 1:10"]);
    expect(errors("@await a\n  p\n@catch a b\n  p")).toEqual(["WHIP2011 3:8"]);
    expect(errors("@await a\n  p\n@pending\n")).toEqual(["WHIP2010 3:1"]);
    expect(errors("@pending\n  p")).toEqual(["WHIP2007 1:1"]);
    expect(errors("@catch\n  p")).toEqual(["WHIP2007 1:1"]);
  });

  test("WHIP3032 in a live component, WHIP3026 in a client block", () => {
    const live = compile("@server\n  state n = 1\n\n@await x\n  p {x}", { filename: "Live.whip", id: "Live" });
    expect(live.diagnostics.map((d) => d.code)).toContain("WHIP3032");
    const client = compile('@client\n  fetch data: string[] = "/api"\n\n@if data.data\n  @await x\n    p {x}', {
      filename: "Client.whip",
      id: "Client",
    });
    expect(client.diagnostics.map((d) => d.code)).toContain("WHIP3026");
  });

  test("`defer` and the other built-ins cannot name a load", () => {
    const { diagnostics } = compile("@route\n  load defer = 1\n\np", { filename: "pages/x.whip", id: "x" });
    expect(diagnostics.map((d) => d.message)).toEqual(["`defer` is already declared by `@route`."]);
  });

  test("the shadow declares the loaded value and the error", () => {
    const source =
      "@route\n  load posts = defer(Promise.resolve([1]))\n\n@await posts\n  p {posts}\n@pending\n  p\n@catch e\n  p";
    const { file } = parse(source, "pages/x.whip");
    const { code } = shadow(file, source, { filename: "pages/x.whip" });
    expect(code).toContain("const posts = $$awaited($$a");
    expect(code).toContain("const e: unknown = $$caught();");
    expect(code).toContain("const { ctx, t, redirect, notFound, defer } = $$route();");
  });
});

interface Loaded {
  readonly default: { render(props: object, options?: object): Promise<string> };
}

async function component(source: string): Promise<Loaded["default"]> {
  const { code, diagnostics } = compile(source, { filename: "Card.whip", id: "Card" });
  expect(diagnostics).toEqual([]);
  // A generated module whose default export is a component.
  return ((await import(`${writeModule(code, "Card")}/Card.whip.ts`)) as Loaded).default;
}

describe("rendering @await without a stream", () => {
  const source =
    "@props\n  value: unknown\n\n@await value as v\n  p {String(v)}\n@pending\n  p Wait\n@catch error\n  p.e {error instanceof Error ? error.message : ''}";

  test("waits for deferred values, promises and plain values", async () => {
    const card = await component(source);
    expect(await card.render({ value: defer(Promise.resolve(1)) })).toBe("<p>1</p>");
    expect(await card.render({ value: Promise.resolve(2) })).toBe("<p>2</p>");
    expect(await card.render({ value: 3 })).toBe("<p>3</p>");
  });

  test("a failure shows @catch, or the plain message without one", async () => {
    const card = await component(source);
    expect(await card.render({ value: defer(Promise.reject(new Error("no"))) })).toBe('<p class="e">no</p>');
    const bare = await component("@props\n  value: unknown\n\n@await value as v\n  p {String(v)}");
    expect(await bare.render({ value: defer(Promise.reject(new Error("no"))) })).toBe(DEFER_ERROR);
  });

  test("a template error in the content is thrown, since the page has not been sent yet", async () => {
    const then = () => Promise.reject(new Error("bug"));
    await expect(awaitBlock(1, then, null, null)).rejects.toThrow("bug");
  });

  test("defer() marks a value and handles its rejection", () => {
    expect(isDeferred(defer(1))).toBe(true);
    expect(isDeferred(Promise.resolve(1))).toBe(false);
    expect(isDeferred(null)).toBe(false);
  });
});

const STYLES: PageStyles = {
  head: () => Promise.resolve('<link rel="stylesheet" href="/_whippet/styles/a.css">'),
  stream: '<script async src="/_whippet/stream/x.js"></script>',
  live: () => Promise.resolve('<script type="module" src="/_whippet/runtime.js"></script>'),
  client: () => Promise.resolve('<script type="module" src="/c.js"></script>'),
};

describe("streamed pages", () => {
  test("a page without @whippetHead fills its blocks in before it is sent", async () => {
    const output = await renderPageOutput(
      [],
      null,
      STYLES,
      async () =>
        `<main>${await awaitBlock(defer(Promise.resolve("late")), (v) => Promise.resolve(`<b>${String(v)}</b>`), null, null)}</main>`,
      "",
      true,
    );
    expect(output).toEqual({ body: "<main><b>late</b></main>", links: "" });
  });

  test("late content that needs the runtime gets it at the end, and errors in it show the message", async () => {
    const output = await renderPageOutput(
      [],
      null,
      STYLES,
      async () => {
        const live = await awaitBlock(
          defer(Promise.resolve(1)),
          () => Promise.resolve('<div data-w-client="a/B"></div>'),
          null,
          null,
        );
        const broken = await awaitBlock(defer(Promise.resolve(1)), () => Promise.reject(new Error("bug")), null, null);
        return `<html><head>${head()}</head><body>${live}${broken}</body></html>`;
      },
      "",
      true,
    );
    const text = typeof output.body === "string" ? output.body : await new Response(output.body).text();
    expect(output.links).toBe(
      "</_whippet/styles/a.css>; rel=preload; as=style, </_whippet/stream/x.js>; rel=preload; as=script",
    );
    expect(text).toContain(DEFER_ERROR);
    expect(text).toContain(
      '<script type="module" src="/_whippet/runtime.js"></script><script type="module" src="/c.js"></script></body></html>',
    );
  });

  test("fetch lines in late content: a chunk carries what is new, a page without @whippetHead one payload", async () => {
    const scope = {
      request: new Request("http://x/"),
      dispatch: (request: Request) => Promise.resolve(Response.json({ path: new URL(request.url).pathname })),
      origins: [],
      apiBase: undefined,
      clientOnly: false,
    };
    const fetched = (path: string) => async () => {
      const result = await fetchData<{ path: string }>({ id: "c", name: "n", url: () => path });
      return `<i>${String(result.data?.path)}</i>`;
    };
    const page = (withHead: boolean) => async () => {
      const shell = await fetched("/a")();
      const late = await awaitBlock(defer(Promise.resolve(1)), fetched("/b"), null, null);
      const again = await awaitBlock(defer(Promise.resolve(1)), fetched("/a"), null, null);
      return `<html><head>${withHead ? head() : ""}</head><body>${shell}${late}${again}</body></html>`;
    };
    const streamed = await withFetchScope(scope, () => renderPageOutput([], null, STYLES, page(true), "", true));
    const text = typeof streamed.body === "string" ? "" : await new Response(streamed.body).text();
    expect(text.indexOf('id="whippet-data"')).toBeLessThan(text.indexOf(SHELL_END));
    expect(text).toContain(
      'data-w-data="{&quot;c#n#/b&quot;:{&quot;data&quot;:{&quot;path&quot;:&quot;/b&quot;}}}"><i>/b</i>',
    );
    // `/a` was in the shell's payload: its second use adds nothing.
    expect(text).toMatch(/<template data-w-chunk="\d"><i>\/a<\/i>/);

    const whole = await withFetchScope(scope, () => renderPageOutput([], null, STYLES, page(false), "", true));
    const html = typeof whole.body === "string" ? whole.body : "";
    expect(html).not.toContain("data-w-chunk");
    expect(html).toContain('"c#n#/a"');
    expect(html).toContain('"c#n#/b"');
    expect(latePayload()).toBe("");
  });

  test("renderWithHead never streams", async () => {
    const html = await renderWithHead([], null, STYLES, async () => {
      expect(streamRegistry()).toBeNull();
      return `<head>${head()}</head>${await awaitBlock(defer(Promise.resolve("x")), (v) => Promise.resolve(String(v)), null, null)}`;
    });
    expect(html).toContain("</head>x");
  });

  test("a visitor who leaves stops the stream", async () => {
    const { registry, drain } = streamCollector();
    registry.add(new Promise(() => undefined));
    const body = streamBody("<p>", drain(), () => Promise.resolve("</p>"));
    const reader = body.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("<p>");
    await reader.cancel();
    expect(chunkHtml({ id: "3", html: "x" })).toBe('<template data-w-chunk="3">x</template><!--w:c-->');
  });

  test("a load still running when the visitor leaves finishes, and nothing more is written (decision 0802)", async () => {
    const { registry, drain } = streamCollector();
    const load = Promise.withResolvers<string>();
    let finished = false;
    registry.add(
      load.promise.then((html) => {
        finished = true;
        return html;
      }),
    );
    let tails = 0;
    const body = streamBody("<p>", drain(), () => {
      tails += 1;
      return Promise.resolve("</p>");
    });
    const reader = body.getReader();
    await reader.read();
    // The stream is waiting for the load when the visitor leaves.
    const pending = reader.read();
    await Bun.sleep(5);
    await reader.cancel();
    expect((await pending).done).toBe(true);
    load.resolve("late");
    await Bun.sleep(5);
    expect(finished).toBe(true);
    expect(tails).toBe(0);
  });

  test("who may get a stream", () => {
    expect(mayStream(new Request("http://x/"))).toBe(true);
    expect(mayStream(new Request("http://x/", { method: "HEAD" }))).toBe(false);
    expect(mayStream(new Request("http://x/", { headers: { "x-whippet-navigate": "1" } }))).toBe(true);
    expect(mayStream(new Request("http://x/", { headers: { "x-whippet-prerender": "1" } }))).toBe(false);
    expect(
      mayStream(new Request("http://x/", { headers: { "user-agent": "Mozilla/5.0 (compatible; bingbot/2.0)" } })),
    ).toBe(false);
  });

  test("the stream script's tag and URL", () => {
    const script = streamScript("/_w");
    expect(script.tag).toMatch(/^<script async src="\/_w\/stream\/[0-9a-f]+\.js"><\/script>$/);
    expect(script.serve(new Request("http://x/_w/stream/0.js"))).toBeNull();
  });
});

describe("Link headers", () => {
  test("stylesheets, scripts, module preloads and fonts of this site", () => {
    const value = linkHeader(
      '<link rel="stylesheet" href="/a.css"><script type="module" src="/b.js"></script><script src="/c.js"></script>' +
        '<link rel="modulepreload" href="/d.js"><link rel="preload" as="font" href="/e.woff2" type="font/woff2">' +
        '<link rel="preload" as="image" href="/f.png" crossorigin><link rel="preload" as="video" href="/g.mp4">' +
        '<link rel="preload" href="/h"><link rel="icon" href="/i.ico"><link rel="stylesheet" href="https://cdn.x/j.css">' +
        '<script src="//cdn.x/k.js"></script><script>inline()</script><link rel="stylesheet" href="/a.css">' +
        '<link rel="stylesheet" href="/l,m.css">',
    );
    expect(value.split(", ")).toEqual([
      "</a.css>; rel=preload; as=style",
      "</b.js>; rel=modulepreload",
      "</c.js>; rel=preload; as=script",
      "</d.js>; rel=modulepreload",
      "</e.woff2>; rel=preload; as=font; crossorigin",
      "</f.png>; rel=preload; as=image; crossorigin",
    ]);
  });

  test("at most twelve", () => {
    const tags = Array.from({ length: 20 }, (_, i) => `<script src="/${String(i)}.js"></script>`).join("");
    expect(linkHeader(tags).split(", ")).toHaveLength(12);
  });
});

describe("compressing streamed bodies", () => {
  const body = () => {
    const { registry, drain } = streamCollector();
    registry.add(Promise.resolve("<p>late</p>".repeat(50)));
    return streamBody("<p>shell</p>".repeat(100), drain(), () => Promise.resolve("</html>"));
  };
  const html = (stream: ReadableStream<Uint8Array>) =>
    new Response(stream, { headers: { "content-type": "text/html; charset=utf-8", etag: '"a"' } });

  for (const [encoding, decode] of [
    ["br", brotliDecompressSync],
    ["zstd", zstdDecompressSync],
    ["gzip", gunzipSync],
  ] as const) {
    test(encoding, async () => {
      const request = new Request("http://x/", { headers: { "accept-encoding": encoding } });
      const response = await compressResponse(request, html(body()));
      expect(response.headers.get("content-encoding")).toBe(encoding);
      expect(response.headers.get("etag")).toBe('W/"a"');
      const text = new TextDecoder().decode(decode(new Uint8Array(await response.arrayBuffer())));
      expect(text).toContain("<p>late</p>");
      expect(text.endsWith("</html>")).toBe(true);
    });
  }

  test("sent as it is to a client that accepts no coding", async () => {
    const response = await compressResponse(new Request("http://x/"), html(body()));
    expect(response.headers.get("content-encoding")).toBeNull();
    expect(response.headers.get("vary")).toBe("Accept-Encoding");
    expect(await response.text()).toContain("<p>late</p>");
  });

  test("a visitor who leaves stops the compressor", async () => {
    let cancelled = false;
    const source = markStreamed(
      new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.enqueue(new TextEncoder().encode("x"));
        },
        cancel() {
          cancelled = true;
        },
      }),
    );
    const reader = compressPieces(source, "gzip").getReader();
    await reader.read();
    await reader.cancel();
    expect(cancelled).toBe(true);
  });
});
