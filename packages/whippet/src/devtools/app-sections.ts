/**
 * The Emails and Flags tabs of the DevTools (decision 0549), registered by the engine in the app process of
 * `whippet dev` only. Emails lists the templates of `app/emails` with a preview rendered from sample props and the
 * messages kept in the dev outbox; Flags shows every flag's rules and lets the developer set overrides.
 */
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Mailer } from "../email/mailer";
import { renderEmail } from "../email/render";
import { escape } from "../server/escape";
import { isComponent } from "../server/component";
import type { FlagRule } from "../flags/define";
import type { FlagState } from "../flags/store";
import { registerDevtoolsSection } from "./sections";

/** The file of sample props, next to the templates: `export default { Welcome: { name: "Ada" } }`. */
export const SAMPLES_FILE = "samples.ts";

function templateNames(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((file) => file.endsWith(".whip"))
    .map((file) => file.slice(0, -".whip".length))
    .sort();
}

async function sampleProps(folder: string, name: string): Promise<unknown> {
  const file = join(folder, SAMPLES_FILE);
  if (!existsSync(file)) return {};
  const module: unknown = await import(pathToFileURL(file).href);
  const samples: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
  const props: unknown = typeof samples === "object" && samples !== null ? Reflect.get(samples, name) : undefined;
  return props ?? {};
}

function textPage(text: string): string {
  return `<!doctype html><meta charset="utf-8"><pre style="white-space: pre-wrap; font: 14px/1.5 monospace; margin: 16px">${escape(text)}</pre>`;
}

function ruleText(rules: readonly FlagRule[] | undefined): string[] {
  return (rules ?? []).map((rule) => (typeof rule === "string" ? rule : "(function)"));
}

/**
 * Registers the Emails and Flags sections.
 *
 * @example
 * ```ts
 * registerAppSections({ root, flags: flagState, mailer: mail });
 * ```
 */
export function registerAppSections(options: {
  readonly root: string;
  readonly flags: FlagState;
  readonly mailer: Mailer | null;
}): void {
  const { mailer, flags } = options;
  const folder = resolve(options.root, mailer?.templates ?? "app/emails");
  registerDevtoolsSection("emails", {
    data: () => ({
      configured: mailer !== null,
      outbox: mailer?.outbox !== null && mailer?.outbox !== undefined,
      templates: templateNames(folder),
      sent: (mailer?.outbox?.messages ?? []).map((entry) => ({
        id: entry.id,
        at: entry.at,
        to: entry.message.to.map((mailbox) => mailbox.address),
        subject: entry.message.subject,
      })),
    }),
    async view(params) {
      const text = params.get("format") === "text";
      const sent = params.get("sent");
      if (sent !== null) {
        const entry = mailer?.outbox?.messages.find((candidate) => candidate.id === sent);
        if (entry === undefined) return null;
        return text ? textPage(entry.message.text) : entry.message.html;
      }
      const name = params.get("template");
      // Only names listed from the folder, so a request cannot import any other file.
      if (name === null || !templateNames(folder).includes(name)) return null;
      const module: unknown = await import(pathToFileURL(join(folder, `${name}.whip`)).href);
      const component: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : null;
      if (!isComponent(component)) return null;
      try {
        const email = await renderEmail(component, await sampleProps(folder, name));
        return text ? textPage(`Subject: ${email.subject ?? "(none)"}\n\n${email.text}`) : email.html;
      } catch (error) {
        return textPage(`${name} did not render:\n\n${error instanceof Error ? error.message : String(error)}`);
      }
    },
  });
  registerDevtoolsSection("flags", {
    data: () => ({
      flags: Object.entries(flags.definitions).map(([name, definition]) => {
        const override = flags.override(name);
        return {
          name,
          description: definition.description ?? "",
          default: definition.default ?? false,
          rollout: definition.rollout?.percent ?? null,
          allow: ruleText(definition.allow),
          deny: ruleText(definition.deny),
          public: definition.public === true,
          override: override?.value ?? null,
          identities: override?.identities ?? {},
        };
      }),
    }),
    async act(message) {
      const name = message.name;
      const value = message.value;
      const identity = message.identity;
      if (message.action !== "set" || typeof name !== "string" || (typeof value !== "boolean" && value !== null)) {
        throw new TypeError('Send { section: "flags", action: "set", name, value: true | false | null }.');
      }
      await flags.set(name, value, typeof identity === "string" && identity !== "" ? identity : undefined);
      return { ok: true };
    },
  });
}
