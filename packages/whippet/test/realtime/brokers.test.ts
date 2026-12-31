/**
 * Shared brokers (decisions 0706 and 0707): Redis pub/sub and Postgres LISTEN/NOTIFY. Two hubs stand for two
 * processes; two apps, each run against its own hub, share a broker double the way two servers share Redis.
 * Real servers are used when `WHIPPET_TEST_REDIS_URL` and `WHIPPET_TEST_POSTGRES_URL` name them.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { SQL } from "bun";
import { dispatch } from "../../src/data/events";
import { postgresBroker, redisBroker, type RedisPubSubLike } from "../../src/realtime/brokers";
import { brokerFrom, realtimeConfig } from "../../src/realtime/config";
import {
  createHub,
  currentBroker,
  memoryBroker,
  publish,
  subscribeTopics,
  withHub,
  type Delivered,
  type Hub,
  type PushBroker,
} from "../../src/realtime/hub";
import { firstRender, postJson, pushApp, readUntil, store } from "./fixtures";

/** A Redis server double: channels fan out to every subscribed client, in order. */
function redisNetwork() {
  const channels = new Map<string, Set<(message: string, channel: string) => void>>();
  const client = (): RedisPubSubLike & { closed: boolean } => ({
    closed: false,
    publish(channel, message) {
      for (const listener of channels.get(channel) ?? []) listener(message, channel);
      return Promise.resolve(channels.get(channel)?.size ?? 0);
    },
    subscribe(channel, listener) {
      const set = channels.get(channel) ?? new Set();
      set.add(listener);
      channels.set(channel, set);
      return Promise.resolve(set.size);
    },
    unsubscribe(channel, listener) {
      channels.get(channel)?.delete(listener);
      return Promise.resolve();
    },
    close() {
      this.closed = true;
    },
  });
  return {
    broker: (channel?: string): PushBroker =>
      redisBroker({
        clients: { publisher: client(), subscriber: client() },
        ...(channel === undefined ? {} : { channel }),
      }),
    raw: client,
  };
}

/** Collects what a hub delivers on `topics`. */
function collect(hub: Hub, topics: string[]): Delivered[] {
  const seen: Delivered[] = [];
  withHub(hub, () => subscribeTopics(topics, (message) => seen.push(message)));
  return seen;
}

describe("two processes on one broker", () => {
  test("every hub, the publisher's included, hears each message once, in order", async () => {
    const network = redisNetwork();
    const one = createHub(network.broker());
    const two = createHub(network.broker());
    const seenOne = collect(one, ["orders"]);
    const seenTwo = collect(two, ["orders"]);
    await withHub(one, () => publish("orders", { n: 1 }));
    await withHub(two, () => publish("orders", { n: 2 }));
    await withHub(one, () => publish("other"));
    expect(seenOne.map((message) => message.detail)).toEqual([{ n: 1 }, { n: 2 }]);
    expect(seenTwo.map((message) => message.detail)).toEqual([{ n: 1 }, { n: 2 }]);
    // Ids stay per process: each hub numbers what it delivered (decision 0706).
    expect(seenTwo.map((message) => message.seq)).toEqual([1, 2]);
  });

  test("malformed messages on a shared channel are dropped", async () => {
    const network = redisNetwork();
    const hub = createHub(network.broker("shared"));
    const seen = collect(hub, ["orders"]);
    const outsider = network.raw();
    await outsider.publish("shared", "not json");
    await outsider.publish("shared", "42");
    await outsider.publish("shared", JSON.stringify({ topic: "two words" }));
    await outsider.publish("shared", JSON.stringify({ topic: "orders" }));
    expect(seen).toHaveLength(1);
    expect(seen[0]?.detail).toBeNull();
  });

  test("a model change in one process refreshes listeners in the other (live queries)", async () => {
    const network = redisNetwork();
    const one = createHub(network.broker());
    const two = createHub(network.broker());
    const seen = collect(two, ["model:posts"]);
    await withHub(one, () => dispatch(new Map(), { model: "posts", event: "created", ids: [7], rows: [] }, true));
    expect(seen.map((message) => message.detail)).toEqual([{ event: "created", ids: [7] }]);
  });

  test("a push stream on one app hears a publish from another app", async () => {
    store.orders = [];
    const network = redisNetwork();
    const one = createHub(network.broker());
    const two = createHub(network.broker());
    const appOne = pushApp();
    const appTwo = pushApp();
    const { listen } = await withHub(two, () => firstRender(appTwo, "ada"));
    const controller = new AbortController();
    const response = await withHub(two, () =>
      postJson(appTwo, "/_whippet/events", { tokens: [listen] }, { "x-user": "ada" }, controller.signal),
    );
    expect(response.status).toBe(200);
    const reading = readUntil(response, (text) => text.includes("event: refresh"));
    await Bun.sleep(20);
    // Published while handling a request of the first app.
    await withHub(one, async () => {
      expect((await appOne.handle(new Request("http://localhost/"))).status).toBe(200);
      await publish("orders:ada", { from: "one" });
    });
    const text = await reading;
    controller.abort();
    expect(text).toContain('"detail":{"from":"one"}');
  });

  test("unsubscribing stops delivery; brokers it was given are not closed", async () => {
    const network = redisNetwork();
    const publisher = network.raw();
    const subscriber = network.raw();
    const broker = redisBroker({ clients: { publisher, subscriber } });
    const seen: unknown[] = [];
    const stop = broker.subscribe((message) => seen.push(message.detail));
    await broker.ready?.();
    await broker.publish({ topic: "a", detail: 1 });
    stop();
    await broker.publish({ topic: "a", detail: 2 });
    expect(seen).toEqual([1]);
    await broker.close?.();
    expect(publisher.closed).toBe(false);
  });
});

describe("the broker option", () => {
  const saved = { redis: Bun.env.REDIS_URL, database: Bun.env.DATABASE_URL };
  afterAll(() => {
    for (const [name, value] of [
      ["REDIS_URL", saved.redis],
      ["DATABASE_URL", saved.database],
    ] as const) {
      if (value === undefined) Reflect.deleteProperty(Bun.env, name);
      else Bun.env[name] = value;
    }
  });

  test("names, addresses and objects", async () => {
    expect(brokerFrom(undefined)).toBeNull();
    expect(brokerFrom("memory")).toBeNull();
    const redis = brokerFrom("redis");
    expect(redis?.owned).toBe(true);
    await redis?.broker.close?.();
    expect(brokerFrom({ url: "rediss://cache:6380", channel: "c" })?.owned).toBe(true);
    Bun.env.DATABASE_URL = "postgres://localhost:1/x";
    expect(brokerFrom("postgres")?.owned).toBe(true);
    expect(brokerFrom({ url: "postgresql://localhost:1/x" })?.owned).toBe(true);
    const own = memoryBroker();
    expect(brokerFrom(own)).toEqual({ broker: own, owned: false });
    expect(() => brokerFrom("kafka")).toThrow('whippet: realtime.broker: "kafka" is not a broker.');
    expect(() => brokerFrom({ url: 1 })).toThrow("`url` must be a string");
    expect(() => brokerFrom({ url: "redis://x", channel: 1 })).toThrow("`channel` must be a string.");
    expect(() => brokerFrom({ url: "nats://x" })).toThrow('"nats" addresses are not supported');
    delete Bun.env.DATABASE_URL;
    expect(() => postgresBroker()).toThrow('"postgres" needs a url or DATABASE_URL');
    expect(() => postgresBroker({ url: "postgres://x", channel: "a-b" })).toThrow("must be letters, digits");
  });

  test("installs the broker in the hub and closes what it opened", async () => {
    const hub = createHub();
    const network = redisNetwork();
    const publisher = network.raw();
    const subscriber = network.raw();
    const broker = redisBroker({ clients: { publisher, subscriber } });
    await withHub(hub, async () => {
      const config = realtimeConfig({ broker });
      expect(currentBroker()).toBe(broker);
      await config.close();
    });
    expect(publisher.closed).toBe(false);
  });

  test("warns the first worker when several share no broker", () => {
    Bun.env.WHIPPET_WORKERS = "2";
    Bun.env.WHIPPET_WORKER_ID = "0";
    const warned: string[] = [];
    const original = console.warn;
    const originalLog = console.log;
    console.warn = (...args: unknown[]) => void warned.push(args.join(" "));
    console.log = (...args: unknown[]) => void warned.push(args.join(" "));
    try {
      withHub(createHub(), () => realtimeConfig({}));
    } finally {
      console.warn = original;
      console.log = originalLog;
      delete Bun.env.WHIPPET_WORKERS;
      delete Bun.env.WHIPPET_WORKER_ID;
    }
    expect(warned.join("\n")).toContain("publish() reaches only the visitors of the worker that calls it");
  });
});

const redisUrl = Bun.env.WHIPPET_TEST_REDIS_URL;
const postgresUrl = Bun.env.WHIPPET_TEST_POSTGRES_URL;

async function acrossServers(make: () => PushBroker, large: boolean): Promise<void> {
  const brokers = [make(), make()];
  const [one, two] = brokers.map((broker) => createHub(broker));
  if (one === undefined || two === undefined) throw new Error("two hubs");
  for (const broker of brokers) await broker.ready?.();
  const topic = `t${crypto.randomUUID().slice(0, 8)}`;
  const seenOne = collect(one, [topic]);
  const seenTwo = collect(two, [topic]);
  const big = "x".repeat(10_000);
  await withHub(one, () => publish(topic, { n: 1 }));
  if (large) await withHub(two, () => publish(topic, { n: 2, big }));
  await withHub(two, () => publish(topic, { n: 3 }));
  const expected = large ? [1, 2, 3] : [1, 3];
  const deadline = Date.now() + 3000;
  while ((seenOne.length < expected.length || seenTwo.length < expected.length) && Date.now() < deadline) {
    await Bun.sleep(20);
  }
  const numbers = (seen: Delivered[]): unknown[] =>
    seen.map((message): unknown =>
      typeof message.detail === "object" && message.detail !== null ? Reflect.get(message.detail, "n") : null,
    );
  expect(numbers(seenOne)).toEqual(expected);
  expect(numbers(seenTwo)).toEqual(expected);
  for (const hub of [one, two]) hub.stop();
  for (const broker of brokers) await broker.close?.();
}

if (redisUrl !== undefined && redisUrl !== "") {
  test("redis (server): two brokers hear each other once", async () => {
    const channel = `whippet-test-${crypto.randomUUID()}`;
    await acrossServers(() => redisBroker({ url: redisUrl, channel }), false);
  });
} else {
  test.skip("redis (server): set WHIPPET_TEST_REDIS_URL to run the broker against a real Redis", () => undefined);
}

if (postgresUrl !== undefined && postgresUrl !== "") {
  test("postgres (server): two brokers hear each other once, large messages through the table, in order", async () => {
    const channel = `whippet_test_${crypto.randomUUID().replaceAll("-", "").slice(0, 10)}`;
    await acrossServers(() => postgresBroker({ url: postgresUrl, channel }), true);
    const sql = new SQL(postgresUrl);
    await sql.unsafe(`DROP TABLE IF EXISTS ${channel}_messages`);
    await sql.close();
  });
} else {
  test.skip("postgres (server): set WHIPPET_TEST_POSTGRES_URL to run the broker against a real Postgres", () =>
    undefined);
}
