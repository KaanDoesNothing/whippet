/**
 * What cannot work, or works differently, in a Vercel function (decision 0780). A function has a read-only disk
 * apart from `/tmp`, keeps memory only while its instance lives, may run as many instances at once, does not accept
 * WebSocket upgrades, and stops when its response ends or its maximum duration is reached. The build still
 * succeeds: an app may use such a feature only in development, and each message says what to use instead.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { CONFIG_FILES } from "../../config";
import { EXTERNAL } from "../build";

/**
 * One finding: `warn` for something that fails or loses data on Vercel, `note` for something that works differently.
 *
 * @example
 * ```ts
 * const finding: VercelFinding = { level: "warn", text: "WebSocket routes cannot run in a Vercel function." };
 * ```
 */
export interface VercelFinding {
  readonly level: "warn" | "note";
  readonly text: string;
}

/**
 * What the checks read about a project.
 *
 * @example
 * ```ts
 * const facts: ProjectFacts = { config: {}, files: [], sources: new Map(), bundle: "" };
 * ```
 */
export interface ProjectFacts {
  /** The config file's default export, or `{}`. */
  readonly config: object;
  /** Project-relative paths with `/` of the files the checks look at: socket routes and job folders. */
  readonly files: readonly string[];
  /** The text of the config and of every `.ts` and `.js` file under `app/`, by project-relative path. */
  readonly sources: ReadonlyMap<string, string>;
  /** The server bundle, to find packages it imports at runtime. */
  readonly bundle: string;
}

const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

const SHARED_DRIVERS = new Set(["redis", "postgres"]);

/** Findings about `storage` mounts: files on disk, and no shared driver at all. */
function storageFindings(storage: unknown): VercelFinding[] {
  const findings: VercelFinding[] = [];
  const mounts = typeof storage === "object" && storage !== null ? Object.entries(storage) : [];
  let shared = false;
  for (const [base, mount] of mounts) {
    const driver = field(mount, "driver");
    // A driver object (`redisDriver()`, ...) is the app's choice; only named drivers are known here.
    if (driver === undefined || (typeof driver === "string" && SHARED_DRIVERS.has(driver))) shared = true;
    const onDisk = driver === "fs" || (driver === "sqlite" && field(mount, "path") !== ":memory:");
    if (onDisk) {
      findings.push({
        level: "warn",
        text:
          `storage.${base === "" ? '""' : base} uses the ${driver} driver, but a Vercel function can only write ` +
          "to /tmp, which each instance has to itself and loses. Mount a redis or postgres driver there.",
      });
    }
  }
  if (!shared) {
    findings.push({
      level: "note",
      text:
        "ctx.storage is kept in memory by each function instance: the page cache, rate limits, locks and flag " +
        "overrides are not shared and are lost when the instance stops. Mount a redis or postgres driver to share them.",
    });
  }
  return findings;
}

/** Findings about the job queue, which also carries email and notifications (decision 0579). */
function jobFindings(config: object, files: readonly string[]): VercelFinding[] {
  const jobs = field(config, "jobs");
  const used =
    (jobs !== undefined && jobs !== false) ||
    field(config, "email") !== undefined ||
    files.some((file) => /^app\/(?:jobs|listeners|notifications)\//.test(file));
  if (!used) return [];
  const backend = field(jobs, "backend");
  const findings: VercelFinding[] = [
    {
      level: "warn",
      text:
        "Job workers do not run in a Vercel function, so enqueued jobs, listeners, notifications and email wait " +
        "until `whippet jobs work` runs on a server of its own against the same queue.",
    },
  ];
  if (backend !== "redis" && typeof backend !== "object") {
    findings.push({
      level: "warn",
      text:
        'The job queue is SQLite (data/whippet.sqlite) in production, which a function cannot write. Set jobs: { backend: "redis" } ' +
        "and REDIS_URL.",
    });
  }
  return findings;
}

/** Findings about realtime: WebSocket routes, and server-sent events across instances. */
function realtimeFindings(config: object, files: readonly string[]): VercelFinding[] {
  const findings: VercelFinding[] = [];
  const sockets = files.filter((file) => /\/socket\.[jt]s$/.test(file));
  if (sockets.length > 0) {
    findings.push({
      level: "warn",
      text: `Vercel functions do not accept WebSocket connections, so ${sockets.join(", ")} cannot run there.`,
    });
  }
  const realtime = field(config, "realtime");
  if (realtime !== undefined && realtime !== false) {
    const broker = field(realtime, "broker");
    const sharedBroker = broker === "redis" || broker === "postgres" || typeof broker === "object";
    findings.push({
      level: sharedBroker ? "note" : "warn",
      text:
        "Live updates stream from a function, which Vercel stops at its maximum duration; browsers reconnect." +
        (sharedBroker
          ? ""
          : ' Each instance has its own memory broker, so a publish reaches only the pages on that instance: set realtime: { broker: "redis" }.'),
    });
  }
  return findings;
}

/** A factory call that keeps data on the local disk, unless every call names an in-memory database. */
interface DiskFactory {
  readonly calls: RegExp;
  readonly inMemory?: RegExp;
  readonly text: string;
}

const IN_MEMORY = (name: string): RegExp => new RegExp(`\\b${name}\\s*\\(\\s*\\{\\s*path:\\s*["']:memory:["']`, "g");

/** Factory calls in the app's sources that keep data on the local disk. A source scan: the values are only known at runtime. */
const DISK_FACTORIES: readonly DiskFactory[] = [
  {
    calls: /\bdiskUploads\s*\(/g,
    text: "diskUploads() keeps uploads on the function's disk, which is read-only. Use s3Uploads().",
  },
  {
    calls: /\bdefineDatabase\s*\(/g,
    inMemory: IN_MEMORY("defineDatabase"),
    text: "defineDatabase() opens a SQLite file, which a function cannot write and each instance has to itself. Use Postgres.",
  },
  {
    calls: /\bsqliteSessionStore\s*\(/g,
    text: "sqliteSessionStore() keeps sessions in a SQLite file each function instance has to itself. Use cookie sessions or a redis storage.",
  },
  {
    calls: /\bsqliteBackend\s*\(/g,
    inMemory: IN_MEMORY("sqliteBackend"),
    text: "sqliteBackend() keeps the job queue in a SQLite file a function cannot write. Use redisBackend().",
  },
  {
    calls: /\b(?:fsDriver|sqliteDriver)\s*\(/g,
    inMemory: IN_MEMORY("sqliteDriver"),
    text: "fsDriver() and sqliteDriver() write to the function's disk, which is read-only. Use redis or postgres.",
  },
];

const count = (pattern: RegExp | undefined, source: string): number =>
  pattern === undefined ? 0 : (source.match(pattern)?.length ?? 0);

/** Findings about factories that store on disk, and the default upload folder. */
function diskFindings(config: object, sources: ReadonlyMap<string, string>): VercelFinding[] {
  const findings: VercelFinding[] = [];
  for (const { calls, inMemory, text } of DISK_FACTORIES) {
    const users = [...sources]
      .filter(([, source]) => count(calls, source) > count(inMemory, source))
      .map(([file]) => file);
    if (users.length > 0) findings.push({ level: "warn", text: `${users.join(", ")}: ${text}` });
  }
  const uploads = field(config, "uploads");
  if (uploads !== undefined && field(uploads, "storage") === undefined) {
    findings.push({
      level: "warn",
      text: "uploads keeps files in data/uploads by default, which a function cannot write. Set uploads.storage to s3Uploads().",
    });
  }
  return findings;
}

/** Findings about packages the bundle imports at runtime: the function has no node_modules. */
function externalFindings(bundle: string): VercelFinding[] {
  const imported = EXTERNAL.filter((name) =>
    new RegExp(`(?:from|import\\()\\s*["'][^"']*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["'/]`).test(bundle),
  );
  if (imported.length === 0) return [];
  return [
    {
      level: "warn",
      text:
        `The server imports ${imported.join(", ")} at runtime (Markdown compiled on request), and the function has no ` +
        "node_modules. Compile that content at build time, with prerendering.",
    },
  ];
}

/**
 * Everything the build should tell about running this project on Vercel.
 *
 * @example
 * ```ts
 * vercelFindings({ config: { scheduledTasks: { "@daily": "report" } }, files: [], sources: new Map(), bundle: "" });
 * // [{ level: "note", text: "scheduledTasks run as Vercel Cron Jobs ..." }, { level: "note", text: "ctx.storage ..." }]
 * ```
 */
export function vercelFindings(facts: ProjectFacts): VercelFinding[] {
  const { config } = facts;
  const findings: VercelFinding[] = [];
  const schedule = field(config, "scheduledTasks");
  if (typeof schedule === "object" && schedule !== null && Object.keys(schedule).length > 0) {
    findings.push({
      level: "note",
      text:
        "scheduledTasks run as Vercel Cron Jobs on the production deployment, in UTC, calling /_whippet/cron/<n>. " +
        "Set CRON_SECRET in the project; Hobby plans allow one run a day.",
    });
  }
  findings.push(
    ...storageFindings(field(config, "storage")),
    ...jobFindings(config, facts.files),
    ...realtimeFindings(config, facts.files),
    ...diskFindings(config, facts.sources),
    ...externalFindings(facts.bundle),
  );
  return findings;
}

const posix = (path: string): string => path.split(sep).join("/");

/** Every file under `dir`, recursively, skipping `node_modules`. */
function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(path));
    else files.push(path);
  }
  return files;
}

/**
 * Gathers the facts the checks read from a project and its finished build.
 *
 * @example
 * ```ts
 * vercelFindings(projectFacts("/repo/site", config, "/repo/site/dist/server.js"));
 * ```
 */
export function projectFacts(root: string, config: unknown, bundlePath: string): ProjectFacts {
  const files = walk(join(root, "app")).map((file) => posix(relative(root, file)));
  const sources = new Map<string, string>();
  for (const file of files.filter((path) => /\.[cm]?[jt]s$/.test(path))) {
    sources.set(file, readFileSync(join(root, file), "utf8"));
  }
  for (const name of CONFIG_FILES) {
    if (existsSync(join(root, name))) sources.set(name, readFileSync(join(root, name), "utf8"));
  }
  return {
    config: typeof config === "object" && config !== null ? config : {},
    files,
    sources,
    bundle: existsSync(bundlePath) ? readFileSync(bundlePath, "utf8") : "",
  };
}
