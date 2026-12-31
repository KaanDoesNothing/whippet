/**
 * The mailer (decisions 0540 and 0546): renders a component, checks the message, and hands it to a transport with
 * retries, or to the job queue (decision 0579). The app's mailer comes from the `email` config option and is `ctx.email`;
 * `sendEmail()` uses it from anywhere (tasks, forms, scripts). In tests and under `whippet dev` messages go to an
 * in-memory outbox instead of the real transport, unless `outbox: false`.
 */
import { t } from "elysia";
import type { Component } from "../server/component";
import { parseDuration, type DurationString } from "../session/duration";
import { parseSize, type SizeString } from "../server/size";
import { backoffDelays, defineJob, JobFailure, type Backoff, type Job } from "../jobs/define";
import { enqueue } from "../jobs/enqueue";
import { runJobs } from "../jobs/worker";
import { parseMailbox, type AddressInput } from "./address";
import { providerTransport, PROVIDERS, type Provider, type ProviderOptions } from "./http";
import { createMessage, type EmailMessage, type MessageInput } from "./message";
import { renderEmail } from "./render";
import { smtpTransport } from "./smtp";
import { isTransient, outboxTransport, withRetries, type Outbox, type Transport } from "./transport";
import { traced } from "../telemetry/instrument";
import { SpanKind } from "../telemetry/tracer";

/** Each delivery in a client span with the transport and the number of recipients, never addresses (0728). */
function tracedTransport(transport: Transport): Transport {
  return {
    name: transport.name,
    send: (message) =>
      traced(
        "email send",
        {
          "whippet.email.transport": transport.name,
          "whippet.email.recipients": message.to.length + message.cc.length + message.bcc.length,
        },
        () => transport.send(message),
        SpanKind.client,
      ),
  };
}

/**
 * A transport as config gives it: a {@link Transport}, `"test"` for an in-memory outbox, a URL
 * (`smtp://user:pass@host:587`, `smtps://...`, `resend://KEY`, `postmark://TOKEN`, `sendgrid://KEY`,
 * `mailgun://KEY@domain?region=eu`), or a provider with its options.
 *
 * @example
 * ```ts
 * const transport: TransportOption = "smtp://apikey:secret@smtp.example.com:587";
 * const other: TransportOption = { provider: "postmark", apiKey: Bun.env.POSTMARK_TOKEN ?? "" };
 * ```
 */
export type TransportOption = Transport | string | ({ readonly provider: Provider } & ProviderOptions);

/**
 * Options of {@link defineMailer}, and the `email` config option.
 *
 * @example
 * ```ts
 * const email: MailerOptions = { from: "Acme <hello@acme.test>", transport: Bun.env.EMAIL_URL };
 * ```
 */
export interface MailerOptions {
  /** The sender of every message unless `send` names another. */
  readonly from: AddressInput;
  /** Defaults to the `WHIPPET_EMAIL_TRANSPORT` environment variable; required in production. */
  readonly transport?: TransportOption | undefined;
  /** A default `Reply-To`. */
  readonly replyTo?: AddressInput;
  /**
   * Keep messages in memory instead of sending them: what tests and `whippet dev` do by default. `false` sends
   * through the transport in development too. Production always sends.
   */
  readonly outbox?: boolean;
  /** Tries after a transient failure (timeout, SMTP 4xx, HTTP 429 or 5xx). Defaults to 2. */
  readonly retries?: number;
  /**
   * Wait before each retry of a direct send: a duration, or `{ type, delay, max, factor }` as in `defineJob`
   * (decision 0642). Defaults to `{ type: "exponential", delay: "1s", max: "1m", factor: 4 }`: 1, 4, 16 seconds.
   */
  readonly backoff?: Backoff;
  /** Largest message, HTML and text together: bytes or `"10mb"`. Defaults to `"10mb"`. */
  readonly maxSize?: number | SizeString;
  /** Most recipients of one message. Defaults to 50. */
  readonly maxRecipients?: number;
  /**
   * Send through the job queue (the built-in job `email:send` on the queue `email`, decision 0579): `send` returns
   * once the message is queued, and a job worker delivers it, retrying with backoff (1, 4, 16 ... `interval`s) for
   * `retries` more tries (default 7, so 8 in all; the same word as `defineJob`'s, decision 0622). Which processes
   * deliver is the `jobs` option's choice (`jobs: { workers: 0 }` leaves it to `whippet jobs work`); `worker` is
   * still accepted and has no effect.
   */
  readonly queue?:
    boolean | { readonly interval?: number | DurationString; readonly retries?: number; readonly worker?: boolean };
  /** The folder of email templates the DevTools preview, relative to the project. Defaults to `"app/emails"`. */
  readonly templates?: string;
}

/**
 * Options of {@link Mailer.send}.
 *
 * @example
 * ```ts
 * const options: SendOptions = { to: "ada@example.com", subject: "Welcome" };
 * ```
 */
export interface SendOptions {
  readonly to: AddressInput | readonly AddressInput[];
  readonly cc?: AddressInput | readonly AddressInput[];
  readonly bcc?: AddressInput | readonly AddressInput[];
  readonly from?: AddressInput;
  readonly replyTo?: AddressInput;
  /** Defaults to the component's `title` element. */
  readonly subject?: string;
  readonly preheader?: string;
  readonly headers?: Readonly<Record<string, string>>;
  /** `ctx` inside the email component. */
  readonly context?: Readonly<Record<string, unknown>>;
  /** The locale to render the email in, such as the recipient's; defaults to the current request's (decision 0595). */
  readonly locale?: string;
  /** With `queue` configured, `false` sends this one now. */
  readonly queue?: boolean;
}

/**
 * What {@link Mailer.send} answers.
 *
 * @example
 * ```ts
 * const sent: SentEmail = await sendEmail(Welcome, { name: "Ada" }, { to: "ada@example.com" });
 * sent.queued; // false
 * ```
 */
export interface SentEmail {
  /** The transport's message id, or the queue entry's id when queued. */
  readonly id: string | null;
  readonly queued: boolean;
  readonly message: EmailMessage;
}

/**
 * Sends emails: `ctx.email` in routes and components, `mailer()` elsewhere.
 *
 * @example
 * ```ts
 * await ctx.email.send(Welcome, { name: user.name, link }, { to: user.email });
 * ```
 */
export interface Mailer {
  /** Renders `component` with `props` and sends it. */
  send<Props>(component: Component<Props>, props: Props, options: SendOptions): Promise<SentEmail>;
  /** Sends a message whose HTML and text are already made; `from` defaults to the mailer's. */
  sendMessage(
    input: Omit<MessageInput, "from"> & { readonly from?: AddressInput; readonly queue?: boolean },
  ): Promise<SentEmail>;
  /** Delivers due messages of the queue now; resolves to how many were sent. */
  flush(): Promise<number>;
  /** The transport messages really go to: the outbox in tests and development. */
  readonly transport: Transport;
  /** The in-memory outbox when messages are kept instead of sent, else `null`. */
  readonly outbox: Outbox | null;
  /** The folder of templates for the DevTools preview. */
  readonly templates: string;
  /** Starts the queue worker, if there is a queue; the app calls it at startup. */
  start(): void;
  stop(): void;
}

/** The queue of the built-in `email:send` job (decision 0579). */
const QUEUE = "email";

/** A queued message: the rendered message, JSON as `createMessage` made it. */
const QUEUED_EMAIL = t.Object({ message: t.Unknown() });

function providerFromUrl(text: string): TransportOption | null {
  const match = /^([a-z]+):\/\/(.*)$/i.exec(text);
  const scheme = match?.[1]?.toLowerCase() ?? "";
  if (!PROVIDERS.some((name) => name === scheme)) return null;
  // Narrowed by the check above.
  const provider = scheme as Provider;
  const rest = match?.[2] ?? "";
  const [credentials = "", query = ""] = rest.split("?");
  const params = new URLSearchParams(query);
  if (provider !== "mailgun") return { provider, apiKey: decodeURIComponent(credentials) };
  const at = credentials.lastIndexOf("@");
  const region = params.get("region");
  return {
    provider,
    apiKey: decodeURIComponent(at === -1 ? credentials : credentials.slice(0, at)),
    ...(at === -1 ? {} : { domain: credentials.slice(at + 1) }),
    ...(region === "eu" ? { region } : {}),
  };
}

/**
 * Turns a {@link TransportOption} into a transport.
 *
 * @example
 * ```ts
 * resolveTransport("resend://re_123").name; // "resend"
 * ```
 */
export function resolveTransport(option: TransportOption): Transport {
  if (typeof option !== "string") return "send" in option ? option : providerTransport(option.provider, option);
  if (option === "test") return outboxTransport();
  if (/^smtps?:\/\//i.test(option)) return smtpTransport(option);
  const provider = providerFromUrl(option);
  if (provider !== null) return resolveTransport(provider);
  throw new TypeError(
    `whippet: email.transport: "${option.replace(/:\/\/.*/, "://...")}" is not a transport. Use "test", an ` +
      `smtp:// URL, or one of ${PROVIDERS.map((name) => `${name}://`).join(", ")}.`,
  );
}

/**
 * Where the mailer runs: `production` sends for real, anything else keeps messages in the outbox by default.
 *
 * @example
 * ```ts
 * const env: MailerEnvironment = { production: false, log: console.log };
 * ```
 */
export interface MailerEnvironment {
  readonly production: boolean;
  /** Says where a kept message went, in development. */
  readonly log?: (line: string) => void;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

// What `retryDelay: 1000` did before decision 0642: 1, 4, 16 seconds, capped so a long `retries` stays sane.
const EMAIL_BACKOFF = { delay: 1, max: 60, factor: 4 };

function count(value: number | undefined, fallback: number, option: string): number {
  const result = value ?? fallback;
  if (!Number.isSafeInteger(result) || result < 0) {
    throw new TypeError(`whippet: ${option}: ${String(value)} is not a whole number. Use 0 or more.`);
  }
  return result;
}

/**
 * Creates a mailer. Nothing connects until the first message; a bad option throws here.
 *
 * @example
 * ```ts
 * import { defineMailer } from "whippet-lang/email";
 *
 * export const mailer = defineMailer({ from: "Acme <hello@acme.test>", transport: "smtp://localhost:1025" });
 * await mailer.send(Welcome, { name: "Ada" }, { to: "ada@example.com" });
 * ```
 */
export function defineMailer(
  options: MailerOptions,
  environment: MailerEnvironment = { production: Bun.env.NODE_ENV === "production" },
): Mailer {
  const from = parseMailbox(options.from);
  const replyTo = options.replyTo === undefined ? undefined : parseMailbox(options.replyTo);
  const limits = {
    maxSize: parseSize(options.maxSize ?? "10mb", "email.maxSize"),
    maxRecipients: count(options.maxRecipients, 50, "email.maxRecipients"),
  };
  const retries = count(options.retries, 2, "email.retries");
  const delayAfter = backoffDelays(options.backoff, "email.backoff", EMAIL_BACKOFF);
  const env = environment.env ?? Bun.env;
  const configured = options.transport ?? env.WHIPPET_EMAIL_TRANSPORT;
  const keep = environment.production ? false : (options.outbox ?? true);
  let outbox: Outbox | null = null;
  let transport: Transport;
  if (keep || configured === "test") {
    outbox = outboxTransport({ name: keep && configured !== "test" ? "outbox" : "test" });
    transport = outbox;
    // A transport that is set is still checked, so a typo fails in development, not on the first deploy.
    if (configured !== undefined && configured !== "test" && configured !== "") resolveTransport(configured);
  } else if (configured === undefined || configured === "") {
    throw new TypeError(
      "whippet: email.transport: there is no transport. Set WHIPPET_EMAIL_TRANSPORT (such as " +
        "smtp://user:password@host:587 or resend://KEY) or the `transport` option.",
    );
  } else transport = resolveTransport(configured);
  transport = tracedTransport(transport);
  const queueOption = options.queue === true ? {} : options.queue === false ? null : (options.queue ?? null);
  const interval = parseDuration(queueOption?.interval ?? 10, "email.queue.interval") * 1000;
  const queueRetries = count(queueOption?.retries, 7, "email.queue.retries");
  let flushing: Promise<number> | null = null;
  // One queue system (decision 0579): a queued message is the built-in job `email:send`, retried with the same
  // backoff as before (1, 4, 16 ... intervals, up to six hours); a failure that will not pass fails it at once.
  const job: Job<typeof QUEUED_EMAIL> | null =
    queueOption === null
      ? null
      : defineJob({
          name: "email:send",
          queue: QUEUE,
          schema: QUEUED_EMAIL,
          retries: queueRetries,
          backoff: { type: "exponential", delay: interval / 1000, max: "6h", factor: 4 },
          async run({ message }, ctx) {
            try {
              // The job's payload is the EmailMessage `deliver` queued.
              await transport.send(message as EmailMessage);
            } catch (error) {
              const reason = error instanceof Error ? error.message : String(error);
              const final = !isTransient(error) || ctx.attempt >= ctx.maxAttempts;
              if (!final) throw error;
              environment.log?.(`whippet: email ${ctx.id} failed after ${String(ctx.attempt)} tries: ${reason}`);
              throw new JobFailure(reason);
            }
          },
        });

  const deliver = async (message: EmailMessage, queue: boolean | undefined): Promise<SentEmail> => {
    if (job !== null && queue !== false && outbox === null) {
      const { id } = await enqueue(job, { message });
      return { id, queued: true, message };
    }
    const receipt = await withRetries(() => transport.send(message), { retries, delayAfter });
    if (outbox !== null && keep && environment.log !== undefined) {
      const to = message.to.map((mailbox) => mailbox.address).join(", ");
      environment.log(
        `whippet: email to ${to}: ${JSON.stringify(message.subject)} kept in the dev outbox (DevTools, Emails).`,
      );
    }
    return { id: receipt.id, queued: false, message };
  };

  const flushOnce = async (): Promise<number> => (await runJobs({ queues: [QUEUE] })).done;

  return {
    transport,
    outbox,
    templates: options.templates ?? "app/emails",
    async send(component, props, sendOptions) {
      const rendered = await renderEmail(component, props, {
        ...(sendOptions.subject === undefined ? {} : { subject: sendOptions.subject }),
        ...(sendOptions.preheader === undefined ? {} : { preheader: sendOptions.preheader }),
        ...(sendOptions.context === undefined ? {} : { context: sendOptions.context }),
        ...(sendOptions.locale === undefined ? {} : { locale: sendOptions.locale }),
      });
      const subject = rendered.subject;
      if (subject === undefined) {
        throw new TypeError(
          `whippet: email: ${component.id} has no subject. Pass \`subject\` or add a title element to the template.`,
        );
      }
      const message = createMessage(
        {
          from: sendOptions.from ?? from,
          to: sendOptions.to,
          ...(sendOptions.cc === undefined ? {} : { cc: sendOptions.cc }),
          ...(sendOptions.bcc === undefined ? {} : { bcc: sendOptions.bcc }),
          ...(sendOptions.replyTo === undefined
            ? replyTo === undefined
              ? {}
              : { replyTo }
            : { replyTo: sendOptions.replyTo }),
          subject,
          html: rendered.html,
          text: rendered.text,
          ...(sendOptions.headers === undefined ? {} : { headers: sendOptions.headers }),
        },
        limits,
      );
      return deliver(message, sendOptions.queue);
    },
    sendMessage(input) {
      const { queue, ...rest } = input;
      const message = createMessage(
        { ...(replyTo === undefined ? {} : { replyTo }), ...rest, from: input.from ?? from },
        limits,
      );
      return deliver(message, queue);
    },
    flush() {
      // One flush at a time, so the worker and a manual call never send the same entry twice in this process.
      flushing ??= flushOnce().finally(() => {
        flushing = null;
      });
      return flushing;
    },
    // The app's job workers deliver queued messages (`jobs` option, decision 0574); nothing to start here.
    start() {
      return undefined;
    },
    stop() {
      return undefined;
    },
  };
}

let current: Mailer | null = null;

/**
 * Sets the app's mailer; the plugin calls it at startup. Returns the previous one.
 *
 * @example
 * ```ts
 * configureMailer(defineMailer({ from: "hi@acme.test", transport: "test" }));
 * ```
 */
export function configureMailer(mailer: Mailer | null): Mailer | null {
  const previous = current;
  current = mailer;
  return previous;
}

/**
 * The app's mailer, from the `email` config option. Throws when there is none.
 *
 * @example
 * ```ts
 * import { mailer } from "whippet-lang/email";
 *
 * mailer().outbox?.last("ada@example.com")?.message.subject;
 * ```
 */
export function mailer(): Mailer {
  if (current === null) {
    throw new Error(
      'whippet: email: there is no mailer. Add `email: { from: "you@example.com" }` to whippet.config.ts.',
    );
  }
  return current;
}

/**
 * Renders `component` with `props` and sends it with the app's mailer: from actions, server routes, tasks and form
 * handlers alike.
 *
 * @example
 * ```ts
 * import { sendEmail } from "whippet-lang/email";
 * import Welcome from "../emails/Welcome.whip";
 *
 * await sendEmail(Welcome, { name: "Ada" }, { to: "ada@example.com" });
 * ```
 */
export function sendEmail<Props>(component: Component<Props>, props: Props, options: SendOptions): Promise<SentEmail> {
  return mailer().send(component, props, options);
}
