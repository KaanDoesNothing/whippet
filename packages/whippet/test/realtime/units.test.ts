/**
 * The pure parts of real-time (decisions 0420 to 0425): the hub, tokens, the push client's stream parser,
 * backoff and event handling. The browser side runs in Chromium in `examples/realtime`.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { backoff, handleEvent } from "../../src/client/push/push";
import { PUSH, REFRESH } from "../../src/client/push/events";
import { eventParser, type StreamEvent } from "../../src/client/push/sse";
import { realtimeConfig } from "../../src/realtime/config";
import {
  isTopic,
  lastEventId,
  memoryBroker,
  missedSince,
  oldestId,
  publish,
  RECENT_LIMIT,
  setBroker,
  subscribeTopics,
  type PushMessage,
} from "../../src/realtime/hub";
import { decodeListenToken, encodeListenToken, topicList } from "../../src/realtime/token";
import { hmacKeys } from "../../src/server/keys";

afterEach(() => {
  setBroker(memoryBroker());
});

describe("topics and publish", () => {
  test("a topic is 1 to 200 characters without spaces or control characters", () => {
    expect(isTopic("orders:42")).toBe(true);
    expect(isTopic("room/ünïcode@x")).toBe(true);
    expect(isTopic("")).toBe(false);
    expect(isTopic("two words")).toBe(false);
    expect(isTopic("a\u0000b")).toBe(false);
    expect(isTopic("x".repeat(201))).toBe(false);
    expect(isTopic(42)).toBe(false);
  });

  test("publish refuses bad topics, non-JSON and large details", () => {
    expect(() => publish("two words")).toThrow("a topic is 1 to 200 characters");
    expect(() => publish("t", new Date())).toThrow();
    expect(() => publish("t", "x".repeat(17 * 1024))).toThrow("keep it under");
  });

  test("subscribers of a topic hear it, others do not, and unsubscribing stops it", async () => {
    const heard: unknown[] = [];
    const stop = subscribeTopics(["a", "a", "b"], (message) => heard.push([message.topic, message.detail]));
    await publish("a", { n: 1 });
    await publish("c");
    await publish("b");
    stop();
    await publish("a");
    expect(heard).toEqual([
      ["a", { n: 1 }],
      ["b", null],
    ]);
  });

  test("a failing subscriber does not stop the others", async () => {
    const heard: string[] = [];
    const errors = console.error;
    console.error = () => undefined;
    const stops = [
      subscribeTopics(["x"], () => {
        throw new Error("boom");
      }),
      subscribeTopics(["x"], (message) => heard.push(message.topic)),
    ];
    await publish("x");
    console.error = errors;
    for (const stop of stops) stop();
    expect(heard).toEqual(["x"]);
  });

  test("a broker carries messages: what it delivers reaches subscribers, malformed ones are dropped", async () => {
    const sent: PushMessage[] = [];
    let deliver: (message: PushMessage) => void = () => undefined;
    setBroker({
      publish: (message) => void sent.push(message),
      subscribe: (receive) => {
        deliver = receive;
        return () => undefined;
      },
    });
    const heard: string[] = [];
    const stop = subscribeTopics(["remote"], (message) => heard.push(String(message.detail)));
    await publish("remote", "mine");
    expect(sent).toEqual([{ topic: "remote", detail: "mine" }]);
    expect(heard).toEqual([]); // Only what the broker delivers counts, so every process hears it once.
    deliver({ topic: "remote", detail: "from another process" });
    deliver({ topic: "bad topic", detail: 1 });
    stop();
    expect(heard).toEqual(["from another process"]);
  });
});

describe("event ids", () => {
  test("missedSince returns later messages on the topics, or unknown for foreign or evicted ids", async () => {
    const start = lastEventId();
    await publish("m1");
    await publish("m2", 2);
    const missed = missedSince(start, new Set(["m2"]));
    expect(missed !== "unknown" && missed.map((message) => message.detail)).toEqual([2]);
    expect(missedSince("other-1", new Set(["m2"]))).toBe("unknown");
    expect(missedSince(`${start.split("-")[0] ?? ""}-999999999`, new Set())).toBe("unknown");
    for (let index = 0; index <= RECENT_LIMIT; index++) await publish("flood");
    expect(missedSince(start, new Set(["m2"]))).toBe("unknown");
  });

  test("oldestId picks the oldest id of this process, and a foreign id first", async () => {
    const a = lastEventId();
    await publish("o");
    const b = lastEventId();
    expect(oldestId([{ l: b }, { l: a }, {}])).toBe(a);
    expect(oldestId([{ l: b }, { l: "zz-1" }])).toBe("zz-1");
    expect(oldestId([{}])).toBeNull();
  });
});

describe("listen tokens", () => {
  test("round-trip, refuse tampering and another key", async () => {
    const keys = await hmacKeys("k".repeat(32), "snapshot");
    const token = { c: "C", k: ["a"], u: "u", b: "b", x: 9, l: "e-1" };
    const text = await encodeListenToken(keys, token);
    expect(await decodeListenToken(keys, text)).toEqual(token);
    expect(await decodeListenToken(keys, `${text}x`)).toBeNull();
    expect(await decodeListenToken(keys, 42)).toBeNull();
    expect(await decodeListenToken(keys, "nodot")).toBeNull();
    expect(await decodeListenToken(await hmacKeys("j".repeat(32), "snapshot"), text)).toBeNull();
  });

  test("topicList accepts a topic or a list, drops duplicates and explains mistakes", () => {
    expect(topicList("C", "a")).toEqual(["a"]);
    expect(topicList("C", ["a", "a", "b"])).toEqual(["a", "b"]);
    expect(() => topicList("Orders", [42])).toThrow("Orders: listen 42 is not a topic");
    expect(() =>
      topicList(
        "Orders",
        Array.from({ length: 17 }, (_, i) => `t${String(i)}`),
      ),
    ).toThrow("the limit is 16");
  });
});

describe("realtime option", () => {
  test("defaults, sizes and the config error format", () => {
    expect(realtimeConfig({})).toMatchObject({ maxConnections: 10_000, maxMessage: 65_536, open: 0 });
    expect(realtimeConfig({ maxMessage: "1kb" }).maxMessage).toBe(1024);
    expect(() => realtimeConfig({ maxConnections: 0 })).toThrow(/^whippet: realtime\.maxConnections: /);
  });
});

describe("the push client", () => {
  test("eventParser follows the SSE format: fields, comments, multi-line data, CRLF split across chunks", () => {
    const events: StreamEvent[] = [];
    const feed = eventParser((event) => events.push(event));
    feed("retry: 10\nid: a-1\nevent: open\ndata: {}\n\n: ping\n\n");
    feed("event: refresh\r");
    feed("\ndata: one\ndata:two\n");
    feed("\n");
    feed("data: plain\n\n");
    expect(events).toEqual([
      { id: "a-1", type: "open", data: "{}" },
      { id: "a-1", type: "refresh", data: "one\ntwo" },
      { id: "a-1", type: "message", data: "plain" },
    ]);
  });

  test("backoff doubles from about one second up to thirty, with jitter", () => {
    expect(backoff(0, () => 1)).toBe(1000);
    expect(backoff(3, () => 1)).toBe(8000);
    expect(backoff(20, () => 1)).toBe(30_000);
    expect(backoff(0, () => 0)).toBe(500);
  });

  test("handleEvent refreshes each named root once and fires the details on their roots", () => {
    const fired: string[][] = [[], []];
    const roots = fired.map((log) => {
      const target = new EventTarget();
      target.addEventListener(REFRESH, () => log.push("refresh"));
      target.addEventListener(PUSH, (event) => {
        log.push(JSON.stringify((event as CustomEvent).detail)); // A PUSH event is always a CustomEvent.
      });
      // The handler only reads `isConnected` and calls `dispatchEvent`.
      return Object.assign(target, { isConnected: true }) as unknown as Element;
    });
    handleEvent({ id: null, type: "refresh", data: '{"r":[0,0,5],"e":[{"topic":"t","detail":1,"r":[1]}]}' }, roots);
    handleEvent({ id: null, type: "open", data: '{"r":[1]}' }, roots);
    handleEvent({ id: null, type: "refresh", data: "not json" }, roots);
    expect(fired).toEqual([["refresh"], ['{"topic":"t","detail":1}']]);
  });
});
