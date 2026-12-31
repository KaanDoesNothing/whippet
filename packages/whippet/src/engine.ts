/**
 * The server engine of the plugin (decisions 0400 to 0419): storage, runtime config, route rules and scheduled
 * tasks, created once at startup from the config. The plugin calls into it from a few places; everything else
 * lives in `storage/`, `rules/` and `tasks/`.
 */
import { resolve } from "node:path";
import type { RuntimeConfig } from "./index";
import { compileRouteRules, type RouteRules, type RouteRuleTable } from "./rules/config";
import { answerCached, matchRule, rulesHook } from "./rules/handle";
import { cdnConfig, configureCdn, withCacheTags, type CdnOptions } from "./server/cache-tags";
import {
  configureRuntimeConfig,
  publicConfigTag,
  resolveRuntimeConfig,
  type RuntimeConfigOption,
} from "./runtime-config";
import { storageFromConfig, type StorageConfig } from "./storage/config";
import { configureStorage } from "./storage/registry";
import type { RootStorage } from "./storage/storage";
import { planSchedule, startScheduler, type ScheduledTasks, type Scheduler } from "./tasks/scheduler";
import { configureTasks } from "./tasks/task";
import { layeredTasks } from "./modules/layer-dirs";
import { configureMailer, defineMailer, mailer, type MailerOptions } from "./email/mailer";
import { checkFlags, type FlagsOption } from "./flags/define";
import { configureFlags, createFlagState, flagValues } from "./flags/store";
import { setupJobs, type JobsOption } from "./jobs/config";
import { setupNotifications, type NotificationsOptions } from "./notifications/config";
import type { ResolvedContext } from "./session/types";
import { tracing } from "./devtools/trace";
import { configureLogging } from "./log/index";
import { watchQueriesInDevelopment } from "./data/devtools";
import { loggerFromOptions, type LoggingOptions } from "./log/config";
import type { Logger } from "./log/logger";

/**
 * The engine's options of the plugin.
 *
 * @example
 * ```ts
 * const options: EngineOptions = { routeRules: { "/blog/**": { swr: 600 } }, runtimeConfig: { public: {} } };
 * ```
 */
export interface EngineOptions {
  /**
   * Storage mounts (decision 0405): `{ cache: { driver: "fs", base: ".whippet/cache" } }`. Everything not mounted
   * lives in memory. `ctx.storage` in requests, `storage()` from `whippet-lang/storage` elsewhere.
   */
  readonly storage?: StorageConfig;
  /**
   * Settings by path pattern (decisions 0410 to 0414): `redirect`, `headers`, `cors`, `swr`, `isr`, `cache` and
   * `prerender`, such as `{ "/blog/**": { swr: 600 }, "/old": { redirect: "/new" } }`.
   */
  readonly routeRules?: RouteRules;
  /**
   * Cache tags for a CDN (decisions 0743 and 0744): `true` sends `Surrogate-Key` and `Cache-Tag` with the route
   * rule's `tags` and the models a request read; `purge` is called with the tags `invalidate()` and model writes
   * purge. Off by default.
   */
  readonly cdn?: boolean | CdnOptions;
  /**
   * Runtime config (decision 0415): defaults that `WHIPPET_*` environment variables override at startup, as
   * `ctx.config`; the `public` part also reaches the browser.
   */
  readonly runtimeConfig?: RuntimeConfigOption;
  /**
   * The folder of tasks (decision 0417), for example `"./app/tasks"`. Relative to `root`. Default with
   * `whippet.config.ts`: `app/tasks` when that folder exists.
   */
  readonly tasks?: string;
  /** Cron expressions and the tasks they start (decision 0418): `{ "0 * * * *": ["cleanup"] }`. */
  readonly scheduledTasks?: ScheduledTasks;
  /**
   * Email (decisions 0540 to 0546): `{ from, transport }`, as `ctx.email` and `sendEmail()`. The transport defaults
   * to `WHIPPET_EMAIL_TRANSPORT`; tests and `whippet dev` keep messages in an outbox.
   */
  readonly email?: MailerOptions;
  /**
   * Feature flags (decisions 0547 to 0549): `{ newCheckout: { default: false, rollout: { percent: 20 } } }`, as
   * `ctx.flags`, with overrides stored under `flags:` in storage.
   */
  readonly flags?: FlagsOption;
  /**
   * Logging channels (decision 0583): `{ level, channels, default, redact }`, behind `log` from `whippet-lang/log`
   * and `ctx.log`. Default: the console, readable in development and JSON lines in production.
   */
  readonly logging?: LoggingOptions;
  /**
   * Background jobs (decisions 0570 to 0575): `{ backend, workers, queues }`. The queue is in memory outside
   * production and in `data/whippet.sqlite` in production; the app process runs 2 workers.
   */
  readonly jobs?: JobsOption;
  /** Where the database channel of notifications stores them (decision 0578): `{ database }`. */
  readonly notifications?: NotificationsOptions;
}

/**
 * What the plugin needs from the engine.
 *
 * @example
 * ```ts
 * const engine: Engine = createEngine(options, { root, buildId: () => "dev" });
 * ```
 */
export interface Engine {
  readonly storage: RootStorage;
  readonly config: RuntimeConfig;
  readonly rules: RouteRuleTable;
  /** The logger of the `logging` option (decision 0583). */
  readonly log: Logger;
  /**
   * Adds `config`, `storage`, `flags` and `email` to a request's context, hidden from spreading like `session`.
   * `identity` buckets the flags; everyone is `"guest"` without it.
   */
  attach(context: object, identity?: (ctx: ResolvedContext) => string): void;
  /** Resolves once flag overrides were read from storage; requests wait for it before `attach`. */
  ready(): Promise<void>;
  /** The rules hook before routing: a redirect or preflight response, or `null` after adding headers. */
  onRequest(request: Request, headers: Record<string, unknown>): Response | null;
  /** Answers a page or server route through the rules' cache when one applies. */
  answer(request: Request, wroteCookie: () => boolean, compute: () => Promise<Response>): Promise<Response>;
  /** Whether a cache rule applies to the request's path: such pages are rendered whole, never streamed (0741). */
  caches(request: Request): boolean;
  /**
   * The `navigation` head option of the page styles, with the public config tag in front: the one head slot
   * filled on every page. Empty when there is neither.
   */
  headOptions(other: ((html: string) => Promise<string>) | undefined): {
    readonly navigation?: (html: string) => Promise<string>;
  };
  start(): void;
  stop(): Promise<void>;
}

/**
 * Whether this process runs the schedule. Every process does when locks are shared, since the locks pick one per
 * run (decision 0704). With locks private to each process (memory), only the first worker of `whippet start
 * --workers` runs it, so a schedule does not run once per worker.
 *
 * @example
 * ```ts
 * runsSchedule(store, { WHIPPET_WORKER_ID: "1" }); // false with memory storage
 * ```
 */
export function runsSchedule(store: RootStorage, env: Readonly<Record<string, string | undefined>>): boolean {
  const worker = env.WHIPPET_WORKER_ID;
  return worker === undefined || worker === "0" || store.locate("locks:schedule").driver.shared === true;
}

/**
 * Creates the engine from the plugin's options: checks every option (throwing `whippet: <key>: ...` errors),
 * opens storage, resolves runtime config from `Bun.env`, and finds tasks. Nothing is scheduled until `start()`.
 *
 * @example
 * ```ts
 * const engine = createEngine(options, { root, buildId: () => live.buildId, pathOf: stripLocale });
 * ```
 */
export function createEngine(
  options: EngineOptions,
  context: {
    readonly root: string;
    readonly buildId: () => string;
    readonly pathOf?: (path: string) => string;
    readonly env?: Readonly<Record<string, string | undefined>>;
    readonly production?: boolean;
    /** The page cache keys on the request's host too, because the config has no `site.url` (decision 0817). */
    readonly cacheByHost?: boolean;
  },
): Engine {
  const rules = compileRouteRules(options.routeRules);
  // Cache tag headers and CDN purging for the whole process, like the storage registry (decision 0743).
  configureCdn(cdnConfig(options.cdn));
  const config = resolveRuntimeConfig(options.runtimeConfig, context.env ?? Bun.env);
  const tasks =
    // With the tasks of the layers the project extends (decision 0484).
    options.tasks === undefined
      ? new Map<string, string>()
      : layeredTasks(context.root, resolve(context.root, options.tasks));
  configureTasks(tasks);
  const plan = planSchedule(options.scheduledTasks, [...tasks.keys()]);
  const store = storageFromConfig(options.storage, context.root);
  configureStorage(store);
  configureRuntimeConfig(config);
  const env = context.env ?? Bun.env;
  const production = context.production ?? env.NODE_ENV === "production";
  // Messages kept in the dev outbox are announced in the terminal; tests stay quiet.
  const log =
    env.NODE_ENV === "test"
      ? undefined
      : (line: string) => {
          console.log(line);
        };
  const mail =
    options.email === undefined
      ? null
      : defineMailer(options.email, { production, env, ...(log === undefined ? {} : { log }) });
  configureMailer(mail);
  const flagState = createFlagState(checkFlags(options.flags ?? {}), () => store);
  configureFlags(flagState);
  const jobs = setupJobs(options.jobs, { root: context.root, production });
  const inbox = setupNotifications(options.notifications, { root: context.root, production });
  const logging = loggerFromOptions(options.logging, { production, root: context.root });
  configureLogging(logging);
  // The N+1 query check (decision 0751): in development only, and quiet under `bun test`.
  watchQueriesInDevelopment(!production && env.NODE_ENV !== "test");
  // The DevTools tabs of email and flags, only under `whippet dev` (decision 0549).
  if (tracing()) {
    void import("./devtools/app-sections").then(({ registerAppSections }) => {
      registerAppSections({ root: context.root, flags: flagState, mailer: mail });
    });
    void import("./jobs/devtools").then(({ registerJobsSection }) => {
      registerJobsSection();
    });
    void import("./data/devtools").then(({ registerDataSection }) => {
      registerDataSection();
    });
  }
  const pathOf = context.pathOf ?? ((path: string) => path);
  const tag = publicConfigTag(config.public);
  let scheduler: Scheduler | null = null;
  return {
    storage: store,
    log: logging,
    config,
    rules,
    attach(target, identity) {
      for (const [name, value] of [
        ["config", config],
        ["storage", store],
      ] as const) {
        if (Object.hasOwn(target, name)) {
          throw new Error(`whippet: context: \`${name}\` is reserved for the app's ${name}. Rename that field.`);
        }
        Object.defineProperty(target, name, { value, enumerable: false });
      }
      // `flags` and `email` are only reserved when the app uses them, so existing contexts keep their fields.
      if (Object.hasOwn(target, "flags") && options.flags !== undefined) {
        throw new Error("whippet: context: `flags` is reserved for the app's feature flags. Rename that field.");
      }
      if (!Object.hasOwn(target, "flags")) {
        // `target` becomes the request's ResolvedContext once the fields above and this one are defined.
        const ctx = target as ResolvedContext;
        const values = flagValues(flagState, ctx, () => (identity === undefined ? "guest" : identity(ctx)));
        Object.defineProperty(target, "flags", { value: values, enumerable: false });
      }
      if (mail !== null) {
        if (Object.hasOwn(target, "email")) {
          throw new Error("whippet: context: `email` is reserved for the app's mailer. Rename that field.");
        }
        Object.defineProperty(target, "email", { value: mail, enumerable: false });
      } else if (!Object.hasOwn(target, "email")) {
        // Reading `ctx.email` without the option explains what to add.
        Object.defineProperty(target, "email", { get: mailer, enumerable: false });
      }
    },
    ready: () => flagState.ready(),
    onRequest: (request, headers) => (rules.empty ? null : rulesHook(rules, request, headers, pathOf)),
    answer(request, wroteCookie, compute) {
      // Tagged with the rule's tags and the models it reads, for the CDN and the page cache index (decision 0743).
      if (rules.empty) return withCacheTags([], compute);
      const rule = matchRule(rules, new URL(request.url).pathname, pathOf);
      return answerCached(rule.cache, request, () => withCacheTags(rule.tags ?? [], compute), {
        store: store.at("cache"),
        buildId: context.buildId(),
        wroteCookie,
        byHost: context.cacheByHost === true,
      });
    },
    caches(request) {
      if (rules.empty) return false;
      const rule = matchRule(rules, new URL(request.url).pathname, pathOf);
      // A page with tags is meant for a CDN cache, so it is sent whole, with every model it read in its tags.
      return (rule.cache !== null && rule.cache !== undefined) || (rule.tags?.length ?? 0) > 0;
    },
    headOptions(other) {
      if (tag === "") return other === undefined ? {} : { navigation: other };
      return { navigation: async (html) => tag + (other === undefined ? "" : await other(html)) };
    },
    start() {
      if (scheduler === null && plan.length > 0 && runsSchedule(store, env)) scheduler = startScheduler(plan);
      mail?.start();
      jobs.start();
    },
    async stop() {
      const running = scheduler;
      scheduler = null;
      mail?.stop();
      await running?.stop();
      await jobs.stop();
      inbox.close();
      await store.close();
      await logging.close();
    },
  };
}
