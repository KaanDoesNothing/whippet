/**
 * Listen tokens (decision 0422): what a live component's root carries in `data-w-listen` so the page may open a
 * push stream for its topics. The server computes the topics from the `listen` lines and signs them with the
 * component id, the identity, the build id and an expiry; the browser never names a topic itself.
 *
 * Signed with the snapshot keys, over `"push." + payload`: a snapshot's payload is base64url JSON and always
 * starts with `ey`, so a snapshot signature can never pass as a token signature, or the reverse.
 */
import { sign, verify, type Keyring } from "../server/keys";
import { isTopic } from "./hub";
import { listenTarget } from "./model-topic";

/**
 * The decoded token.
 *
 * @example
 * ```ts
 * const token: ListenToken = { c: "app/components/Orders", k: ["orders:7"], u: "user:7", b: "build-1", x: 1767060000 };
 * ```
 */
export interface ListenToken {
  /** Component id. */
  readonly c: string;
  /** Topics. */
  readonly k: readonly string[];
  /** Identity of the user it was rendered for. */
  readonly u: string;
  /** Build id of the server that rendered it. */
  readonly b: string;
  /** Expires at, in seconds since the epoch. */
  readonly x: number;
  /** The hub's last event id when it was rendered, so a stream opened later replays what came between. */
  readonly l?: string;
}

/** The most topics one component may listen to. */
export const MAX_TOPICS = 16;

const DOMAIN = "push.";

/**
 * Encodes and signs a token with the primary key.
 *
 * @example
 * ```ts
 * const text = await encodeListenToken(keys, { c: "views/Orders", k: ["orders"], u: "guest", b: "b1", x });
 * ```
 */
export async function encodeListenToken(keys: Keyring, token: ListenToken): Promise<string> {
  const payload = Buffer.from(JSON.stringify(token), "utf8").toString("base64url");
  return `${payload}.${await sign(keys, DOMAIN + payload)}`;
}

/**
 * Verifies and decodes a token; `null` for anything not signed by one of the keys or not well formed.
 *
 * @example
 * ```ts
 * const token = await decodeListenToken(keys, text);
 * ```
 */
export async function decodeListenToken(keys: Keyring, text: unknown): Promise<ListenToken | null> {
  if (typeof text !== "string" || text.length > 8192) return null;
  const dot = text.lastIndexOf(".");
  const payload = text.slice(0, dot);
  if (dot < 1 || !/^[\w-]+$/.test(payload)) return null;
  if (!(await verify(keys, DOMAIN + payload, text.slice(dot + 1)))) return null;
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null; // Only reachable if the key signed something that is not JSON, which this module never does.
  }
  return isToken(value) ? value : null;
}

function isToken(value: unknown): value is ListenToken {
  if (typeof value !== "object" || value === null) return false;
  const { c, k, u, b, x, l } = value as Record<string, unknown>; // An object; its fields are checked one by one.
  return (
    typeof c === "string" &&
    Array.isArray(k) &&
    k.length <= MAX_TOPICS &&
    k.every(isTopic) &&
    typeof u === "string" &&
    typeof b === "string" &&
    typeof x === "number" &&
    (l === undefined || typeof l === "string")
  );
}

/**
 * Checks what a component's `listen` lines returned: a topic or a list of topics. Throws a developer error
 * naming the component for anything else. Duplicates are dropped.
 *
 * @example
 * ```ts
 * topicList("Orders", ["orders", "orders"]); // ["orders"]
 * ```
 */
export function topicList(component: string, value: unknown): string[] {
  const list: unknown[] = Array.isArray(value) ? value : [value];
  // A model or `db.<table>` stands for its `model:<name>` topic (live queries, decision 0606).
  const topics = [...new Set(list.map((item) => listenTarget(component, item)))];
  for (const topic of topics) {
    if (!isTopic(topic)) {
      throw new TypeError(
        `${component}: listen ${typeof topic === "string" ? JSON.stringify(topic) : String(topic)} is not a topic. A topic is a string of 1 to ` +
          `200 characters without spaces, such as \`orders:\${ctx.user!.id}\`.`,
      );
    }
  }
  if (topics.length > MAX_TOPICS) {
    throw new TypeError(
      `${component} listens to ${String(topics.length)} topics; the limit is ${String(MAX_TOPICS)}. ` +
        `Use a broader topic and let the load pick what changed.`,
    );
  }
  // Every entry passed isTopic above.
  return topics as string[];
}
