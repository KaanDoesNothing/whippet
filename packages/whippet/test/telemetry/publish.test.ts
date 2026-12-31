/**
 * `publish()` and the live refreshes it causes (decision 0764): the publishing span's context stays with the message
 * on the server (and crosses a shared broker), the push stream's event id comes back with the refresh, and the
 * `live refresh` span links to the publish.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { handleEvent } from "../../src/client/push/push";
import { REFRESH } from "../../src/client/push/events";
import { redisBroker, type RedisPubSubLike } from "../../src/realtime/brokers";
import {
  createHub,
  lastEventId,
  publish,
  publishedBy,
  subscribeTopics,
  withHub,
  type Delivered,
} from "../../src/realtime/hub";
import { runInSpan, setPipeline, startSpan, type FinishedSpan } from "../../src/telemetry/tracer";
import { firstRender, postJson, pushApp, store } from "../realtime/fixtures";

const ended: FinishedSpan[] = [];

beforeEach(() => {
  ended.length = 0;
  setPipeline({ sampleRate: 1, onEnd: (span) => void ended.push(span) });
});

afterEach(() => {
  setPipeline(null);
});

describe("publish keeps the publishing span", () => {
  test("a traced publish can be found by its event id in this process only", async () => {
    const span = startSpan("work");
    await runInSpan(span, () => publish("orders"));
    span?.end();
    const id = lastEventId();
    expect(publishedBy(id)).toEqual({
      traceId: span?.context.traceId ?? "missing",
      spanId: span?.context.spanId ?? "missing",
      sampled: true,
      traceState: null,
    });
    expect(publishedBy(`other-epoch-${id.split("-").at(-1) ?? ""}`)).toBeNull();
    expect(publishedBy("no-dash-number-x")).toBeNull();
    expect(publishedBy("nodash")).toBeNull();
  });

  test("nothing is kept outside a span, for an unsampled span, or with tracing off", async () => {
    await publish("orders");
    expect(publishedBy(lastEventId())).toBeNull();
    setPipeline({ sampleRate: 0, onEnd: () => undefined });
    await runInSpan(startSpan("unsampled", { parent: null }), () => publish("orders"));
    expect(publishedBy(lastEventId())).toBeNull();
    setPipeline(null);
    await publish("orders");
    expect(publishedBy(lastEventId())).toBeNull();
  });

  test("a shared broker carries a valid traceparent and drops anything else", async () => {
    const listeners = new Set<(message: string, channel: string) => void>();
    const client = (): RedisPubSubLike => ({
      publish(_channel, message) {
        for (const listener of listeners) listener(message, "whippet:push");
        return Promise.resolve(listeners.size);
      },
      subscribe(_channel, listener) {
        listeners.add(listener);
        return Promise.resolve(1);
      },
      unsubscribe(_channel, listener) {
        listeners.delete(listener);
        return Promise.resolve();
      },
      close: () => undefined,
    });
    const hub = createHub(redisBroker({ clients: { publisher: client(), subscriber: client() } }));
    const seen: Delivered[] = [];
    withHub(hub, () => subscribeTopics(["t"], (message) => seen.push(message)));
    const span = startSpan("work");
    await withHub(hub, () => runInSpan(span, () => publish("t", { id: 1 })));
    const raw = client();
    await raw.publish("whippet:push", JSON.stringify({ topic: "t", detail: null, trace: "forged" }));
    expect(seen[0]?.trace).toBe(`00-${span?.context.traceId ?? ""}-${span?.context.spanId ?? ""}-01`);
    expect(seen[1]).toEqual({ topic: "t", detail: null, seq: 2 });
    hub.stop();
  });
});

describe("the refresh", () => {
  test("the push client hands the event id to the root", () => {
    const details: unknown[] = [];
    const target = new EventTarget();
    target.addEventListener(REFRESH, (event) => details.push((event as CustomEvent).detail));
    // The handler only reads `isConnected` and calls `dispatchEvent`.
    const root = Object.assign(target, { isConnected: true }) as unknown as Element;
    handleEvent({ id: "ep-7", type: "refresh", data: '{"r":[0],"e":[]}' }, [root]);
    expect(details).toEqual(["ep-7"]);
  });

  test("a live refresh span links to the publish named by its event", async () => {
    const app = pushApp();
    const { snapshot } = await firstRender(app, "ada");
    store.orders = ["#2"];
    const work = startSpan("work", { parent: null });
    await runInSpan(work, () => publish("orders"));
    work?.end();
    const event = lastEventId();
    const response = await postJson(
      app,
      "/_whippet",
      { snapshot, bindings: {}, refresh: true, event },
      { "x-user": "ada" },
    );
    expect(response.status).toBe(200);
    const refresh = ended.find((span) => span.name === "live refresh");
    expect(refresh?.links).toEqual([
      {
        context: {
          traceId: work?.context.traceId ?? "missing",
          spanId: work?.context.spanId ?? "missing",
          sampled: true,
          traceState: null,
        },
        attributes: {},
      },
    ]);
    // An unknown event, or none: no link.
    ended.length = 0;
    await postJson(app, "/_whippet", { snapshot, bindings: {}, refresh: true, event: "x-1" }, { "x-user": "ada" });
    await postJson(app, "/_whippet", { snapshot, bindings: {}, refresh: true }, { "x-user": "ada" });
    expect(ended.filter((span) => span.name === "live refresh").map((span) => span.links)).toEqual([[], []]);
  });
});
