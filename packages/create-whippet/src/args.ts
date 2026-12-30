/**
 * Command-line arguments of `create-whippet`. Every option a prompt asks for has a flag, so the command also runs
 * without a terminal (in CI, or from a script).
 */

/** The project starters under `templates/` (decision 0004). */
export const TEMPLATES = ["minimal", "content", "app"] as const;

/** One of {@link TEMPLATES}. */
export type TemplateName = (typeof TEMPLATES)[number];

/** What the command line said. `undefined` means "ask, or use the default". */
export interface Args {
  readonly dir?: string;
  readonly template?: TemplateName;
  readonly tailwind?: boolean;
  readonly install?: boolean;
  readonly git?: boolean;
  /** Path to a checkout's `packages/whippet`, written as a `file:` dependency (decision 0222). */
  readonly local?: string;
  /** `--yes`: use the default for everything the command line leaves open, without asking. */
  readonly yes: boolean;
  readonly help: boolean;
}

/** The help text. */
export const USAGE = `Usage: bun create whippet [folder] [options]
       bunx create-whippet [folder] [options]

Options:
  -t, --template <name>   minimal (one page and a layout), content (Markdown, a blog, prerendering)
                          or app (sign-in with SQLite sessions, a protected page, a form)
  --tailwind              add Tailwind CSS (--no-tailwind to skip the question)
  --no-install            do not run bun install
  --git                   create a git repository with a first commit (--no-git to skip the question)
  --local <path>          depend on a local checkout of whippet-lang (its packages/whippet folder)
  -y, --yes               do not ask; use the defaults for anything not given
  -h, --help              show this help

Without a terminal, nothing is asked: missing options take their defaults
(template minimal, no Tailwind, install, no git) and the folder must be given.

Whippet is an experiment: built out of curiosity to see what AI can do.`;

const BOOLEAN_FLAGS = {
  "--tailwind": ["tailwind", true],
  "--no-tailwind": ["tailwind", false],
  "--install": ["install", true],
  "--no-install": ["install", false],
  "--git": ["git", true],
  "--no-git": ["git", false],
} as const;

function isTemplate(value: string): value is TemplateName {
  return (TEMPLATES as readonly string[]).includes(value);
}

function isBooleanFlag(arg: string): arg is keyof typeof BOOLEAN_FLAGS {
  return Object.hasOwn(BOOLEAN_FLAGS, arg);
}

/**
 * Reads the arguments after the program name. Returns a message for anything it does not understand.
 *
 * @example
 * ```ts
 * parseArgs(["my-app", "--template", "app", "--no-install"]);
 * // { dir: "my-app", template: "app", install: false, yes: false, help: false }
 * parseArgs(["--template", "blog"]); // 'Unknown template "blog". Choose minimal, content or app.'
 * ```
 */
export function parseArgs(argv: readonly string[]): Args | string {
  const found: { -readonly [Key in keyof Args]: Args[Key] } = { yes: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? "";
    const [flag, inline] = arg.startsWith("--") && arg.includes("=") ? arg.split(/=(.*)/s, 2) : [arg, undefined];
    const value = (): string | undefined => {
      if (inline !== undefined) return inline;
      i += 1;
      return argv[i];
    };
    if (flag === "-h" || flag === "--help") {
      found.help = true;
    } else if (flag === "-y" || flag === "--yes") {
      found.yes = true;
    } else if (flag === "-t" || flag === "--template") {
      const name = value();
      if (name === undefined) return `${flag} needs a name: minimal, content or app.`;
      if (!isTemplate(name)) return `Unknown template "${name}". Choose minimal, content or app.`;
      found.template = name;
    } else if (flag === "--local") {
      const path = value();
      if (path === undefined || path === "") return "--local needs the path of whippet-lang (packages/whippet).";
      found.local = path;
    } else if (isBooleanFlag(flag) && inline === undefined) {
      const [key, setting] = BOOLEAN_FLAGS[flag];
      found[key] = setting;
    } else if (arg.startsWith("-")) {
      return `Unknown option ${arg}.`;
    } else if (found.dir === undefined) {
      found.dir = arg;
    } else {
      return `Give one folder, not "${found.dir}" and "${arg}".`;
    }
  }
  return found;
}
