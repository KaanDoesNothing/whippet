/**
 * The built-in kinds of `whippet make` (decision 0581). Each one fills templates from `templates/make`, which are
 * real files laid out like a project, so they are type-checked and linted where they are.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { checkName, routeOf, routeSegments, spell, type NameForms, type RouteSegment } from "./names";
import type { MakeFile, MakeGenerator, MakeInput } from "./types";

/** The templates folder of the package. */
export const TEMPLATES = join(import.meta.dir, "..", "..", "..", "templates", "make");

/**
 * Fills a template: every line holding `__param__` is repeated once per parameter, then each `__key__` is
 * replaced. A placeholder left over is a bug in the template, so it throws.
 *
 * @example
 * ```ts
 * fill("const __camel__ = 1;", { camel: "blogPost" }); // "const blogPost = 1;"
 * ```
 */
export function fill(text: string, values: Readonly<Record<string, string>>, params: readonly string[] = []): string {
  const lines = text
    .split("\n")
    .flatMap((line) =>
      line.includes("__param__") ? params.map((name) => line.replaceAll("__param__", name)) : [line],
    );
  let out = lines.join("\n");
  for (const [key, value] of Object.entries(values)) out = out.replaceAll(`__${key}__`, value);
  const left = /__[A-Za-z]+__/.exec(out);
  if (left !== null) throw new Error(`whippet make: the template still holds ${left[0]}; this is a bug in Whippet.`);
  return out;
}

const template = (path: string): string => readFileSync(join(TEMPLATES, path), "utf8");

/** The values every template may use, from one name. */
function valuesOf(forms: NameForms): Record<string, string> {
  return {
    name: forms.kebab,
    Name: forms.pascal,
    camel: forms.camel,
    title: forms.title,
    plural: forms.plural,
    model: forms.kebab,
    modelPlural: forms.plural,
    modelCamel: forms.camel,
    modelTable: forms.table,
    event: forms.kebab,
    eventCamel: forms.camel,
  };
}

/** Checks a plain name and spells it, or returns the message. */
function named(input: MakeInput): NameForms | string {
  return checkName(input.name) ?? spell(input.name);
}

/** A generator of one file from one template, under `folder`, named by the kebab spelling. */
function simple(
  kind: string,
  description: string,
  requires: string,
  source: string,
  folder: string,
  next?: (forms: NameForms, input: MakeInput) => string | null,
): MakeGenerator {
  return {
    kind,
    description,
    requires,
    files(input) {
      const forms = named(input);
      if (typeof forms === "string") return forms;
      return [{ path: `${folder}/${forms.kebab}.ts`, contents: fill(template(source), valuesOf(forms)) }];
    },
    ...(next === undefined
      ? {}
      : {
          next: (input: MakeInput) => {
            const forms = named(input);
            return typeof forms === "string" ? null : next(forms, input);
          },
        }),
  };
}

/** A component name, optionally in folders: `forms/user-card` → folder `forms`, `UserCard`. */
function componentPath(input: string): { readonly folders: string; readonly forms: NameForms } | string {
  const parts = input.split("/");
  const last = parts.pop() ?? "";
  for (const folder of parts) {
    if (!/^[a-z][a-z0-9-]*$/.test(folder)) {
      return `folders must be lower-case letters, digits and -: ${JSON.stringify(folder)}.`;
    }
  }
  const problem = checkName(last);
  if (problem !== null) return problem;
  return { folders: parts.map((part) => `${part}/`).join(""), forms: spell(last) };
}

function component(kind: string, description: string, source: string, folder: string): MakeGenerator {
  return {
    kind,
    description,
    usage: "<Name>",
    requires: kind === "email" ? "email" : "app",
    files(input) {
      const found = componentPath(input.name);
      if (typeof found === "string") return found;
      const { folders, forms } = found;
      return [{ path: `${folder}/${folders}${forms.pascal}.whip`, contents: fill(template(source), valuesOf(forms)) }];
    },
  };
}

const paramsOf = (segments: readonly RouteSegment[]): string[] =>
  segments.flatMap((segment) => (segment.kind === "static" ? [] : [segment.name]));

/** The title of a route: its last named part, or "Home". */
function routeTitle(segments: readonly RouteSegment[]): string {
  const named = segments.filter((segment) => segment.kind === "static" && segment.text !== "index");
  const last = named.at(-1);
  return last?.kind === "static" ? spell(last.text.replaceAll(".", " ")).title : "Home";
}

const page: MakeGenerator = {
  kind: "page",
  description: "A page in app/pages, with a @route section",
  usage: "<path>",
  requires: "app",
  files(input) {
    const segments = routeSegments(input.name);
    if (typeof segments === "string") return segments;
    const { file, url } = routeOf(segments);
    const params = paramsOf(segments);
    const source = params.length === 0 ? "app/pages/page.whip" : "app/pages/page-params.whip";
    const values = { title: routeTitle(segments), route: url, path: file };
    return [{ path: `app/pages/${file}.whip`, contents: fill(template(source), values, params) }];
  },
};

const layout: MakeGenerator = {
  kind: "layout",
  description: "A _layout.whip for a folder of pages; `root` for the one around every page",
  usage: "<folder>|root",
  requires: "app",
  files(input) {
    if (input.name === "root" || input.name === "/" || input.name === ".") {
      return [
        { path: "app/pages/_layout.whip", contents: fill(template("app/pages/layout-root.whip"), { title: "App" }) },
      ];
    }
    const segments = routeSegments(input.name);
    if (typeof segments === "string") return segments;
    const last = segments.at(-1);
    const word = last === undefined ? "section" : last.kind === "static" ? last.text : last.name;
    const forms = spell(word.replaceAll(".", " "));
    const values = { name: forms.kebab, title: forms.title };
    return [
      {
        path: `app/pages/${routeOf(segments).file}/_layout.whip`,
        contents: fill(template("app/pages/layout-nested.whip"), values),
      },
    ];
  },
};

const api: MakeGenerator = {
  kind: "api",
  description: "A server route in app/api, made with defineRoute",
  usage: "<path>",
  requires: "app",
  files(input) {
    const segments = routeSegments(input.name);
    if (typeof segments === "string") return segments;
    const { file, url } = routeOf(segments);
    const params = paramsOf(segments);
    const source = params.length === 0 ? "app/api/route.ts" : "app/api/route-params.ts";
    const route = url === "/" ? "/api" : `/api${url}`;
    return [{ path: `app/api/${file}.ts`, contents: fill(template(source), { route }, params) }];
  },
};

const fileExists = (input: MakeInput, path: string) => existsSync(join(input.root, path));

const listener: MakeGenerator = {
  kind: "listener",
  description: "A listener in app/listeners for an event (--event <name>)",
  usage: "<name> --event <event>",
  requires: "events",
  files(input) {
    const forms = named(input);
    if (typeof forms === "string") return forms;
    const event = input.options.event;
    if (typeof event !== "string")
      return "name the event to listen to with --event <name>, such as --event user-registered.";
    const problem = checkName(event);
    if (problem !== null) return `--event: ${problem}`;
    const ev = spell(event);
    const values = { ...valuesOf(forms), event: ev.kebab, eventCamel: ev.camel };
    return [{ path: `app/listeners/${forms.kebab}.ts`, contents: fill(template("app/listeners/listener.ts"), values) }];
  },
  next(input) {
    const event = input.options.event;
    if (typeof event !== "string" || checkName(event) !== null) return null;
    const file = `app/events/${spell(event).kebab}.ts`;
    return fileExists(input, file) ? null : `${file} does not exist yet: run whippet make event ${spell(event).kebab}.`;
  },
};

const test: MakeGenerator = {
  kind: "test",
  description: "A test in test/ with createTestApp, and the Bun preload it needs",
  requires: "test",
  files(input) {
    const forms = named(input);
    if (typeof forms === "string") return forms;
    return [
      { path: `test/${forms.kebab}.test.ts`, contents: fill(template("test/test.ts"), valuesOf(forms)) },
      { path: "bunfig.toml", contents: template("test/bunfig.toml"), ifMissing: true },
      { path: "test/preload.ts", contents: template("test/preload.ts"), ifMissing: true },
    ];
  },
};

/**
 * The built-in generators, in the order the help lists them. `migration` is not here: it compares the models with
 * the last migration (decision 0554), so `whippet make migration` hands over to `whippet make:migration`.
 *
 * @example
 * ```ts
 * BUILT_IN.map((generator) => generator.kind); // ["page", "layout", "component", ...]
 * ```
 */
export const BUILT_IN: readonly MakeGenerator[] = [
  page,
  layout,
  component("component", "A component in app/components", "app/components/Component.whip", "app/components"),
  component(
    "live",
    "A live component in app/components, with @server state and an action",
    "app/components/Live.whip",
    "app/components",
  ),
  api,
  simple(
    "middleware",
    "A global middleware in app/middleware",
    "app",
    "app/middleware/middleware.ts",
    "app/middleware",
  ),
  simple(
    "model",
    "A model in app/models, made with defineModel",
    "data",
    "app/models/__model__.ts",
    "app/models",
    (forms) => `Add ${forms.plural} to the models of defineData in app/db.ts, then run whippet make migration.`,
  ),
  simple(
    "factory",
    "A factory in app/db/factories for a model",
    "data",
    "app/db/factories/__model__.ts",
    "app/db/factories",
    (forms, input) =>
      fileExists(input, `app/models/${forms.kebab}.ts`)
        ? null
        : `app/models/${forms.kebab}.ts does not exist yet: run whippet make model ${forms.kebab}.`,
  ),
  simple(
    "seeder",
    "A seeder in app/db/seeders that uses a model's factory",
    "data",
    "app/db/seeders/__model__.ts",
    "app/db/seeders",
    (forms) =>
      `Call it from app/db/seed.ts, which whippet db seed runs: await ${forms.camel}Seeder(db) after importing it.`,
  ),
  simple("job", "A job in app/jobs, made with defineJob", "jobs", "app/jobs/job.ts", "app/jobs"),
  simple("event", "An event in app/events, made with defineEvent", "events", "app/events/__event__.ts", "app/events"),
  listener,
  simple(
    "notification",
    "A notification in app/notifications",
    "notifications",
    "app/notifications/notification.ts",
    "app/notifications",
  ),
  component("email", "An email template in app/emails", "app/emails/Email.whip", "app/emails"),
  simple(
    "policy",
    "A policy in app/policies, made with definePolicy",
    "accounts",
    "app/policies/policy.ts",
    "app/policies",
    () => "Import the policy once at startup, for example from app/server.ts, so can() and authorize() find it.",
  ),
  simple("task", "A task in app/tasks, made with defineTask", "app", "app/tasks/task.ts", "app/tasks"),
  simple(
    "module",
    "A module in modules/, made with defineModule",
    "modules",
    "modules/module.ts",
    "modules",
    (forms) => `Add it to whippet.config.ts: modules: ["./modules/${forms.kebab}.ts"].`,
  ),
  test,
];

/**
 * Checks the files a generator returned: relative, `/` separated and inside the project. Returns a message for
 * the first that is not.
 *
 * @example
 * ```ts
 * checkFiles("report", [{ path: "../x.ts", contents: "" }]); // "the generator \"report\" returned ..."
 * ```
 */
export function checkFiles(kind: string, files: readonly MakeFile[]): string | null {
  for (const file of files) {
    if (
      file.path === "" ||
      file.path.startsWith("/") ||
      /^[A-Za-z]:/.test(file.path) ||
      file.path.includes("\\") ||
      file.path.split("/").includes("..")
    ) {
      return `the generator "${kind}" returned the path ${JSON.stringify(file.path)}; paths must be relative to the project and stay inside it.`;
    }
  }
  return null;
}
