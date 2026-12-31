/**
 * Extra DevTools sections from features of the app process (decision 0549): the Emails and Flags tabs. A section
 * gives data for the panel's state, may answer actions (setting a flag override) and may render an HTML view (an
 * email preview). Only the app process of `whippet dev` registers sections, behind the DevTools token.
 */

/**
 * One section of the app process.
 *
 * @example
 * ```ts
 * registerDevtoolsSection("flags", { data: () => ({ flags: [] }) });
 * ```
 */
export interface DevtoolsSection {
  /** JSON for the panel, read about once a second while the panel is open; keep it cheap. */
  readonly data: () => unknown;
  /** Answers a change the panel asks for, with JSON. */
  readonly act?: (message: Readonly<Record<string, unknown>>) => Promise<unknown>;
  /** An HTML document for an iframe of the panel, or `null` when `params` name nothing. */
  readonly view?: (params: URLSearchParams) => Promise<string | null>;
}

const sections = new Map<string, DevtoolsSection>();

/**
 * Adds or replaces a section.
 *
 * @example
 * ```ts
 * registerDevtoolsSection("emails", { data: () => ({ templates: ["Welcome"] }) });
 * ```
 */
export function registerDevtoolsSection(name: string, section: DevtoolsSection): void {
  sections.set(name, section);
}

/**
 * A registered section, or `undefined`.
 *
 * @example
 * ```ts
 * await devtoolsSection("flags")?.act?.({ action: "set", name: "beta", value: true });
 * ```
 */
export function devtoolsSection(name: string): DevtoolsSection | undefined {
  return sections.get(name);
}

/**
 * The data of every section by name; a section that throws gives `{ error }` instead.
 *
 * @example
 * ```ts
 * const data = await sectionsData(); // { emails: {...}, flags: {...} }
 * ```
 */
export async function sectionsData(): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const [name, section] of sections) {
    try {
      out[name] = await section.data();
    } catch (error) {
      out[name] = { error: error instanceof Error ? error.message : String(error) };
    }
  }
  return out;
}

/**
 * Forgets every section; for tests.
 *
 * @example
 * ```ts
 * afterEach(() => clearDevtoolsSections());
 * ```
 */
export function clearDevtoolsSections(): void {
  sections.clear();
}
