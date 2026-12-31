/**
 * Transports (decision 0542): what actually delivers a message. A transport is a name and a `send` function, so
 * providers without a built-in adapter take a few lines. The outbox transport keeps messages in memory: it is the
 * `test` transport, and what `whippet dev` uses unless sending is configured for development.
 */
import type { EmailMessage } from "./message";

/**
 * What a transport answers for a delivered message.
 *
 * @example
 * ```ts
 * const receipt: TransportReceipt = { id: "0102018c-provider-id" };
 * ```
 */
export interface TransportReceipt {
  /** The provider's or server's id of the message, when it gives one. */
  readonly id: string | null;
}

/**
 * Delivers checked messages.
 *
 * @example
 * ```ts
 * const console: Transport = {
 *   name: "console",
 *   send: (message) => (console.log(message.subject), Promise.resolve({ id: null })),
 * };
 * ```
 */
export interface Transport {
  readonly name: string;
  send(message: EmailMessage): Promise<TransportReceipt>;
}

/**
 * A failed delivery. `transient` is `true` when trying again later may work (a timeout, a dropped connection,
 * SMTP 4xx replies, HTTP 429 and 5xx); the mailer retries only those.
 *
 * @example
 * ```ts
 * throw new EmailDeliveryError("smtp: 451 try again later", { transient: true });
 * ```
 */
export class EmailDeliveryError extends Error {
  readonly transient: boolean;
  constructor(message: string, options: { readonly transient: boolean; readonly cause?: unknown }) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "EmailDeliveryError";
    this.transient = options.transient;
  }
}

/**
 * Whether a failure may pass on a later try: {@link EmailDeliveryError} says so itself, and other errors (network
 * failures thrown by `fetch` or sockets) count as transient.
 *
 * @example
 * ```ts
 * if (isTransient(error) && attempt < 3) await retry();
 * ```
 */
export function isTransient(error: unknown): boolean {
  if (error instanceof EmailDeliveryError) return error.transient;
  // A programming error (a bad option, a check that failed) will fail the same way again.
  return !(error instanceof TypeError && error.message.startsWith("whippet:"));
}

/**
 * A message kept by an {@link Outbox}.
 *
 * @example
 * ```ts
 * const [last] = outbox.messages.slice(-1);
 * last?.message.subject; // "Welcome"
 * ```
 */
export interface OutboxEntry {
  readonly id: string;
  readonly at: number;
  readonly message: EmailMessage;
}

/**
 * The in-memory transport: messages are kept, newest last, never delivered. The test transport and the dev outbox.
 *
 * @example
 * ```ts
 * const outbox = outboxTransport();
 * await mailer.send(Welcome, { name: "Ada" }, { to: "ada@example.com" });
 * expect(outbox.messages[0]?.message.subject).toBe("Welcome, Ada");
 * ```
 */
export interface Outbox extends Transport {
  readonly messages: readonly OutboxEntry[];
  /** The latest message sent to `address`, or `undefined`. */
  last(address?: string): OutboxEntry | undefined;
  clear(): void;
}

/**
 * Creates an in-memory transport that keeps the last `limit` messages (default 100).
 *
 * @example
 * ```ts
 * const mailer = defineMailer({ transport: outboxTransport(), from: "hi@acme.test" });
 * ```
 */
export function outboxTransport(options: { readonly limit?: number; readonly name?: string } = {}): Outbox {
  const limit = options.limit ?? 100;
  const messages: OutboxEntry[] = [];
  return {
    name: options.name ?? "test",
    messages,
    send(message) {
      const id = crypto.randomUUID();
      messages.push({ id, at: Date.now(), message });
      if (messages.length > limit) messages.splice(0, messages.length - limit);
      return Promise.resolve({ id });
    },
    last(address) {
      for (let i = messages.length - 1; i >= 0; i -= 1) {
        const entry = messages[i];
        if (entry === undefined) continue;
        const all = [...entry.message.to, ...entry.message.cc, ...entry.message.bcc];
        if (address === undefined || all.some((mailbox) => mailbox.address.toLowerCase() === address.toLowerCase())) {
          return entry;
        }
      }
      return undefined;
    },
    clear() {
      messages.length = 0;
    },
  };
}

/**
 * Options of {@link withRetries}.
 *
 * @example
 * ```ts
 * const options: RetryOptions = { retries: 2, delayAfter: (attempt) => 1000 * 4 ** (attempt - 1) };
 * ```
 */
export interface RetryOptions {
  /** Tries after the first, for transient failures only. */
  readonly retries: number;
  /** Milliseconds to wait after failed attempt `attempt` (1-based), before some jitter: a resolved `backoff`. */
  readonly delayAfter: (attempt: number) => number;
}

/**
 * Runs `send`, trying again after transient failures, waiting as `delayAfter` says. The wait is a `setTimeout`, so
 * tests move it on with `jest.useFakeTimers()` instead of waiting.
 *
 * @example
 * ```ts
 * const receipt = await withRetries(() => transport.send(message), { retries: 2, delayAfter: () => 1000 });
 * ```
 */
export async function withRetries<T>(send: () => Promise<T>, options: RetryOptions): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await send();
    } catch (error) {
      if (attempt > options.retries || !isTransient(error)) throw error;
      // Jitter spreads retries of many messages that failed together.
      const wait = options.delayAfter(attempt) * (0.75 + Math.random() * 0.5);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}
