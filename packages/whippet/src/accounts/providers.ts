/**
 * Sign-in methods next to passwords (decisions 0017 and 0564): `defineAuthProvider` and the two built-in ones,
 * magic links and emailed one-time codes. A provider only says who the visitor is; the session, rate limits,
 * hooks and generic messages stay with the accounts system.
 */
import type { FieldErrors } from "../live/types";
import type { AccountsEvent, AccountsHandlers } from "./hooks";
import { newCode } from "./tokens";
import type { AccountUser, MaybePromise, TokenKind, TokenRecord } from "./types";

/**
 * A field of a provider's form on the sign-in page.
 *
 * @example
 * ```ts
 * const field: ProviderField = { name: "email", label: "Email", type: "email", autocomplete: "email" };
 * ```
 */
export interface ProviderField {
  readonly name: string;
  readonly label: string;
  readonly type?: "text" | "email" | "tel";
  readonly autocomplete?: string;
}

/**
 * A message shown on the page a provider sends the visitor to. Codes, not text, so a link cannot make the page
 * say something else.
 *
 * @example
 * ```ts
 * const notice: Notice = "link-sent";
 * ```
 */
export type Notice =
  | "check-email"
  | "link-sent"
  | "code-sent"
  | "reset-sent"
  | "link-expired"
  | "email-verified"
  | "email-change-sent"
  | "password-changed"
  | "signed-out"
  | "signed-out-everywhere"
  | "account-deleted"
  | "verification-sent";

/**
 * What a provider's `signIn` answers: the user to sign in, a notice (and where to show it), field errors, or
 * `null` for a failure, which the visitor sees as one generic message.
 *
 * @example
 * ```ts
 * const result: ProviderResult = { notice: "link-sent" };
 * ```
 */
export type ProviderResult =
  | { readonly user: AccountUser }
  | { readonly notice: Notice; readonly redirect?: string }
  | { readonly errors: FieldErrors }
  | null;

/**
 * The accounts system's pieces a provider may use: single-use, expiring, hashed tokens, the handlers (with their
 * replacements) and links to the app's routes.
 *
 * @example
 * ```ts
 * const secret = await tools.issueToken("magic", user, 900);
 * ```
 */
export interface ProviderTools {
  /** The configured handlers, bound to this request. */
  readonly handlers: {
    readonly [K in keyof AccountsHandlers]: (
      input: Parameters<AccountsHandlers[K]>[0],
    ) => ReturnType<AccountsHandlers[K]>;
  };
  /** Stores a new token for `user` and returns its secret; only its hash is kept. */
  issueToken(
    kind: TokenKind,
    user: AccountUser,
    seconds: number,
    data?: Readonly<Record<string, string | number>>,
  ): Promise<string>;
  /** Finds, checks and deletes a token by its secret; `null` when unknown or expired. */
  consumeToken(kind: TokenKind, secret: string): Promise<TokenRecord | null>;
  /** The user a token belongs to. */
  findUserById(id: string): Promise<AccountUser | null>;
  /** An absolute link to one of the accounts routes, with query parameters. */
  link(route: "magicLink" | "code" | "verifyEmail" | "resetPassword", query: Readonly<Record<string, string>>): string;
  /** The same as a local path, for redirects. */
  path(route: "magicLink" | "code" | "verifyEmail" | "resetPassword", query: Readonly<Record<string, string>>): string;
  /** The configured lifetimes, in seconds. */
  readonly lifetimes: { readonly magicLink: number; readonly code: number };
  /**
   * Counts a failed attempt for `key` and answers whether it reached `max` in the rate-limit window. Counted in
   * shared storage when there is one (decision 0705), so it resolves.
   */
  failed(key: string, max: number): Promise<boolean>;
  /** Stores a short code for `user` as a keyed hash; it works once until `seconds` pass. */
  storeCode(user: AccountUser, code: string, seconds: number): Promise<void>;
  /** Finds, checks and deletes the code `code` of `email`; `null` when wrong or expired. */
  consumeCode(email: string, code: string): Promise<TokenRecord | null>;
  /** Deletes every token of one kind of `user`. */
  dropTokens(user: AccountUser, kind: TokenKind): Promise<void>;
  /** Runs `send` after the response, so its duration does not tell whether the address exists. */
  later(send: () => MaybePromise<void>): void;
}

/**
 * What a provider's `signIn` receives: the posted fields as strings, and the request.
 *
 * @example
 * ```ts
 * const email = input.form.email ?? "";
 * ```
 */
export interface ProviderInput extends AccountsEvent {
  readonly form: Readonly<Record<string, string>>;
}

/**
 * A sign-in method. Its form posts to `<signIn route>/<id>`.
 *
 * @example
 * ```ts
 * const provider: AuthProvider = defineAuthProvider({ id: "sso", label: "Company SSO", signIn: () => null });
 * ```
 */
export interface AuthProvider {
  readonly id: string;
  /** The button text on the sign-in page. */
  readonly label: string;
  /** The fields of its form on the sign-in page; none for a button only. */
  readonly fields: readonly ProviderField[];
  /** Whether the built-in sign-in page shows its form. Default `true`. */
  readonly listed: boolean;
  signIn(input: ProviderInput, tools: ProviderTools): MaybePromise<ProviderResult>;
}

/**
 * Defines a sign-in method (decision 0564). It gets the same session handling, rate limits, hooks and generic
 * messages as passwords: it only answers who the visitor is.
 *
 * @example
 * ```ts
 * import { defineAuthProvider } from "whippet-lang/accounts";
 *
 * export const sso = defineAuthProvider({
 *   id: "sso",
 *   label: "Sign in with Company SSO",
 *   fields: [{ name: "ticket", label: "Ticket" }],
 *   signIn: async ({ form }, tools) => {
 *     const email = await checkTicket(form.ticket ?? "");
 *     return email === null ? null : { user: (await tools.handlers.findUser({ email }))! };
 *   },
 * });
 * ```
 */
export function defineAuthProvider(provider: {
  readonly id: string;
  readonly label: string;
  readonly fields?: readonly ProviderField[];
  readonly listed?: boolean;
  readonly signIn: AuthProvider["signIn"];
}): AuthProvider {
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(provider.id)) {
    throw new TypeError(
      `defineAuthProvider({ id }): ${JSON.stringify(provider.id)} must be lower-case letters, digits and "-".`,
    );
  }
  return Object.freeze({
    id: provider.id,
    label: provider.label,
    fields: provider.fields ?? [],
    listed: provider.listed ?? true,
    signIn: provider.signIn,
  });
}

const EMAIL_FIELD: ProviderField = { name: "email", label: "Email", type: "email", autocomplete: "email" };

/**
 * Sign-in by emailed link. The link opens a page with one button, so a mail scanner that follows links does not
 * use it up; the button posts the token, which works once and expires (`accounts.tokens.magicLink`, default 15
 * minutes). Whether the address exists, the visitor sees the same notice.
 *
 * @example
 * ```ts
 * import { magicLink } from "whippet-lang/accounts";
 *
 * export default defineConfig({ accounts: { providers: [magicLink()] } });
 * ```
 */
export function magicLink(options: { readonly label?: string } = {}): AuthProvider {
  return defineAuthProvider({
    id: "magic-link",
    label: options.label ?? "Email me a sign-in link",
    fields: [EMAIL_FIELD],
    async signIn({ form }, tools) {
      const token = form.token;
      if (token !== undefined) {
        const record = await tools.consumeToken("magic", token);
        const user = record === null ? null : await tools.findUserById(record.userId);
        return user === null ? null : { user };
      }
      const email = (form.email ?? "").trim();
      if (email === "" || email.length > 254) return { errors: { email: "Enter your email address." } };
      tools.later(async () => {
        const user = await tools.handlers.findUser({ email });
        if (user === null) return;
        const secret = await tools.issueToken("magic", user, tools.lifetimes.magicLink);
        await tools.handlers.sendMagicLink({ user, link: tools.link("magicLink", { token: secret }) });
      });
      return { notice: "link-sent" };
    },
  });
}

/** Wrong codes allowed for one address before its codes are thrown away. */
const CODE_ATTEMPTS = 5;

/**
 * Sign-in by a six-digit code sent by email. The code is stored as a keyed hash, works once, expires
 * (`accounts.tokens.code`, default 10 minutes), and all codes of an address are dropped after five wrong tries.
 *
 * @example
 * ```ts
 * import { emailCode } from "whippet-lang/accounts";
 *
 * export default defineConfig({ accounts: { providers: [emailCode()] } });
 * ```
 */
export function emailCode(options: { readonly label?: string } = {}): AuthProvider {
  return defineAuthProvider({
    id: "email-code",
    label: options.label ?? "Email me a code",
    fields: [EMAIL_FIELD],
    async signIn({ form }, tools) {
      const email = (form.email ?? "").trim().toLowerCase();
      if (email === "" || email.length > 254) return { errors: { email: "Enter your email address." } };
      const code = form.code;
      if (code !== undefined) {
        const record = /^\d{6}$/.test(code) ? await tools.consumeCode(email, code) : null;
        if (record === null) {
          if (await tools.failed(`code:${email}`, CODE_ATTEMPTS)) {
            const user = await tools.handlers.findUser({ email });
            if (user !== null) await tools.dropTokens(user, "code");
          }
          return null;
        }
        const user = await tools.findUserById(record.userId);
        return user?.email === email ? { user } : null;
      }
      tools.later(async () => {
        const user = await tools.handlers.findUser({ email });
        if (user === null) return;
        const fresh = newCode();
        await tools.storeCode(user, fresh, tools.lifetimes.code);
        await tools.handlers.sendSignInCode({ user, code: fresh });
      });
      return { notice: "code-sent", redirect: tools.path("code", { email }) };
    },
  });
}
