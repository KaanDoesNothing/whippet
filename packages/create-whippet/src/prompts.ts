/**
 * Turns the command line into complete choices, asking in a terminal for whatever the flags left open.
 */
import { TEMPLATES, type Args, type TemplateName } from "./args";

/** Asks one question and resolves the answer as typed (possibly empty). */
export type Ask = (question: string) => Promise<string>;

/** Everything needed to create a project. */
export interface Choices {
  readonly dir: string;
  readonly template: TemplateName;
  readonly tailwind: boolean;
  readonly install: boolean;
  readonly git: boolean;
}

const DEFAULTS = { dir: "my-app", template: "minimal", tailwind: false, install: true, git: false } as const;

const TEMPLATE_HELP = `Templates:
  1. minimal  one page and a layout
  2. content  Markdown pages, a blog collection, prerendered to static HTML
  3. app      sign-up and sign-in with SQLite sessions, a protected page, a form`;

async function askTemplate(ask: Ask): Promise<TemplateName> {
  for (;;) {
    const answer = (await ask(`${TEMPLATE_HELP}\nTemplate [minimal]: `)).trim().toLowerCase();
    if (answer === "") return DEFAULTS.template;
    const byNumber = TEMPLATES[Number(answer) - 1];
    if (/^\d$/.test(answer) && byNumber !== undefined) return byNumber;
    const byName = TEMPLATES.find((name) => name === answer);
    if (byName !== undefined) return byName;
  }
}

async function askYesNo(ask: Ask, question: string, fallback: boolean): Promise<boolean> {
  for (;;) {
    const answer = (await ask(`${question} ${fallback ? "[Y/n]" : "[y/N]"}: `)).trim().toLowerCase();
    if (answer === "") return fallback;
    if (answer === "y" || answer === "yes") return true;
    if (answer === "n" || answer === "no") return false;
  }
}

/**
 * Fills in every choice. With `ask` (a terminal), it asks for each one the flags did not give; without it
 * (`null`: no terminal, or `--yes`), it uses the defaults, except for the folder, which must then be given.
 * Returns a message when a choice is missing.
 *
 * @example
 * ```ts
 * await resolveChoices({ dir: "blog", template: "content", yes: false, help: false }, null);
 * // { dir: "blog", template: "content", tailwind: false, install: true, git: false }
 * ```
 */
export async function resolveChoices(args: Args, ask: Ask | null): Promise<Choices | string> {
  if (ask === null) {
    if (args.dir === undefined) return "Name the folder for the new project, for example: bun create whippet my-app";
    return {
      dir: args.dir,
      template: args.template ?? DEFAULTS.template,
      tailwind: args.tailwind ?? DEFAULTS.tailwind,
      install: args.install ?? DEFAULTS.install,
      git: args.git ?? DEFAULTS.git,
    };
  }
  const dir = args.dir ?? ((await ask(`Project folder [${DEFAULTS.dir}]: `)).trim() || DEFAULTS.dir);
  const template = args.template ?? (await askTemplate(ask));
  const tailwind = args.tailwind ?? (await askYesNo(ask, "Add Tailwind CSS?", DEFAULTS.tailwind));
  const install = args.install ?? (await askYesNo(ask, "Install dependencies with bun install?", DEFAULTS.install));
  const git = args.git ?? (await askYesNo(ask, "Create a git repository?", DEFAULTS.git));
  return { dir, template, tailwind, install, git };
}
