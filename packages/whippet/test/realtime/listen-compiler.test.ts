/**
 * The `listen` line of `@server` (decision 0420): parsed, checked like a guard (props and `ctx` only), compiled to
 * `topics` only when present, typed as a topic or a list of topics, formatted and served.
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { Elysia } from "elysia";
import { compile } from "../../src/compiler/index";
import { whippet } from "../../src/elysia";
import { component, head } from "../../src/server/runtime";
import { problems, project, TYPE_CHECK_TIMEOUT } from "../check/helpers";
import { load } from "../live-compiler/load";
import { payloadOf } from "./fixtures";

setDefaultTimeout(TYPE_CHECK_TIMEOUT);

const SOURCE = `@props
  room: string

@server
  guard ctx
  listen \`room:\${room}\`
  listen ["rooms", "news"]
  state draft: t.String() = ""
  load count = draft.length

  action clear()
    draft = ""

p {room} {count}
`;

function diagnostics(source: string): string[] {
  return compile(source, { filename: "Room.whip", id: "test/Room" }).diagnostics.map(
    (d) => `${d.code} ${String(d.span.start.line)}:${String(d.span.start.column)} ${d.message}`,
  );
}

describe("listen", () => {
  test("compiles without diagnostics to a topics part", () => {
    const { code, diagnostics: found } = compile(SOURCE, { filename: "Room.whip", id: "test/Room" });
    expect(found).toEqual([]);
    expect(code).toContain("async topics($env: $w.LiveEnv): Promise<readonly unknown[]>");
    expect(code).toContain('return [(`room:${room}`), (["rooms", "news"])];');
  });

  test("a component without listen compiles without topics", () => {
    const { code } = compile(SOURCE.replace(/ {2}listen .*\n/g, ""), { filename: "Room.whip", id: "test/Room" });
    expect(code).not.toContain("topics(");
  });

  test("listen without a topic is WHIP2008", () => {
    expect(diagnostics(SOURCE.replace('listen ["rooms", "news"]', "listen"))).toEqual([
      "WHIP2008 7:3 `listen` needs a topic.",
    ]);
  });

  test("listen cannot read state or loads (WHIP3013)", () => {
    expect(diagnostics(SOURCE.replace('listen ["rooms", "news"]', "listen draft"))).toEqual([
      "WHIP3013 7:10 `draft` is not available in a listen line: topics are computed after the guard, before state, from props and `ctx` only.",
    ]);
    expect(diagnostics(SOURCE.replace('listen ["rooms", "news"]', "listen String(count)"))[0]).toContain(
      "topics are computed before the loads.",
    );
  });

  test("an unknown @server keyword suggests listen", () => {
    const source = SOURCE.replace('listen ["rooms", "news"]', 'listn "x"');
    const [found] = compile(source, { filename: "Room.whip", id: "test/Room" }).diagnostics;
    expect(JSON.stringify(found)).toContain("listen");
  });

  test("whippet check types a topic as a string or a list of strings", () => {
    expect(problems(project({ "Room.whip": SOURCE }))).toEqual([]);
    const found = problems(project({ "Room.whip": SOURCE.replace('listen ["rooms", "news"]', "listen 42") }));
    expect(found.join("\n")).toContain("TS2345");
  });

  test("the compiled component renders with a token of its topics", async () => {
    const Room = await load("Room", SOURCE);
    const Page = component<object>({
      name: "Page",
      id: "test/RoomPage",
      render: async (_props, ctx) =>
        `<head>${head()}</head>${await Room.render({ room: "a" } as never, { context: ctx.context })}`,
    });
    const app = new Elysia()
      .use(whippet({ secret: "q".repeat(32), production: false, context: () => ({ user: 1 }) }))
      .get("/", ({ render }) => render(Page, {}));
    const html = await (await app.handle(new Request("http://localhost/"))).text();
    const listen = /data-w-listen="([^"]+)"/.exec(html)?.[1] ?? "";
    expect(payloadOf(listen).k).toEqual(["room:a", "rooms", "news"]);
    expect(html).toContain("/_whippet/push/");
  });
});
