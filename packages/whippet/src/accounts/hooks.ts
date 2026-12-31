/**
 * The extension points of the accounts system (decisions 0017 and 0563): hooks around each step, handlers that
 * replace one built-in piece each, and what both receive.
 */
import type { FieldErrors, Failure } from "../live/types";
import { isFailure } from "../live/types";
import type { ResolvedContext } from "../session/types";
import type { AccountUser, MaybePromise, NewUser } from "./types";

/**
 * What every hook and handler receives besides its input: the request and its resolved context.
 *
 * @example
 * ```ts
 * const afterSignIn = (_data: { user: AccountUser }, { request }: AccountsEvent) => log(request.url);
 * ```
 */
export interface AccountsEvent {
  readonly request: Request;
  readonly ctx: ResolvedContext;
}

/**
 * What a `before*` hook may answer: nothing to go on unchanged, `fail({ field: "message" })` or `{ errors }` to
 * show messages next to fields, `{ refuse: "message" }` to stop with a message for the whole form, or
 * `{ input }` to go on with changed input.
 *
 * @example
 * ```ts
 * const result: BeforeResult<SignUpInput> = { errors: { email: "Use your work address." } };
 * ```
 */
export type BeforeResult<Input> =
  // eslint-disable-next-line @typescript-eslint/no-invalid-void-type -- a hook may return nothing at all.
  void | undefined | Failure | { readonly input?: Input; readonly errors?: FieldErrors; readonly refuse?: string };

/**
 * What an `after*` hook may answer: nothing, or a local path to go to instead of the usual one.
 *
 * @example
 * ```ts
 * const result: AfterResult = { redirect: "/welcome" };
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-invalid-void-type -- a hook may return nothing at all.
export type AfterResult = void | undefined | { readonly redirect?: string };

/**
 * The sign-up form's values.
 *
 * @example
 * ```ts
 * const input: SignUpInput = { name: "Ada", email: "ada@example.com", password: "correct horse battery" };
 * ```
 */
export interface SignUpInput {
  readonly name: string;
  readonly email: string;
  readonly password: string;
}

/**
 * The sign-in form's values.
 *
 * @example
 * ```ts
 * const input: SignInInput = { email: "ada@example.com", password: "…", remember: true };
 * ```
 */
export interface SignInInput {
  readonly email: string;
  readonly password: string;
  readonly remember: boolean;
}

/**
 * How a visitor signed in: `"password"`, a provider's id such as `"magic-link"`, or an OAuth provider's id.
 *
 * @example
 * ```ts
 * const method: SignInMethod = "magic-link";
 * ```
 */
export type SignInMethod = string;

/**
 * Hooks around each step (decision 0017). `before*` hooks may change the input, add field errors or refuse;
 * `after*` hooks run side effects and may redirect. A hook never turns off the built-in protections.
 *
 * @example
 * ```ts
 * const hooks: AccountsHooks = {
 *   beforeSignUp: (input) => (input.email.endsWith("@example.com") ? undefined : { errors: { email: "Use your work address." } }),
 *   afterSignUp: async ({ user }) => void (await audit("sign-up", user.id)),
 * };
 * ```
 */
export interface AccountsHooks {
  readonly beforeSignUp?: (input: SignUpInput, event: AccountsEvent) => MaybePromise<BeforeResult<SignUpInput>>;
  readonly afterSignUp?: (data: { readonly user: AccountUser }, event: AccountsEvent) => MaybePromise<AfterResult>;
  readonly beforeSignIn?: (input: SignInInput, event: AccountsEvent) => MaybePromise<BeforeResult<SignInInput>>;
  readonly afterSignIn?: (
    data: { readonly user: AccountUser; readonly method: SignInMethod },
    event: AccountsEvent,
  ) => MaybePromise<AfterResult>;
  readonly afterSignOut?: (
    data: { readonly user: AccountUser | null; readonly everywhere: boolean },
    event: AccountsEvent,
  ) => MaybePromise<AfterResult>;
  readonly beforePasswordReset?: (
    input: { readonly email: string },
    event: AccountsEvent,
  ) => MaybePromise<BeforeResult<{ readonly email: string }>>;
  readonly afterPasswordReset?: (
    data: { readonly user: AccountUser },
    event: AccountsEvent,
  ) => MaybePromise<AfterResult>;
  readonly afterEmailVerified?: (
    data: { readonly user: AccountUser },
    event: AccountsEvent,
  ) => MaybePromise<AfterResult>;
  readonly onFailedSignIn?: (
    data: { readonly email: string; readonly method: SignInMethod },
    event: AccountsEvent,
  ) => MaybePromise<void>;
}

/**
 * What a replaceable handler receives next to its input: the request, its context and the built-in handlers,
 * so a replacement can fall back to the default.
 *
 * @example
 * ```ts
 * const findUser: AccountsHandlers["findUser"] = (input, { defaults }) => defaults.findUser(input, …);
 * ```
 */
export interface HandlerEvent extends AccountsEvent {
  readonly defaults: AccountsHandlers;
}

/**
 * The built-in pieces, each replaceable on its own (decision 0017). Replacing one keeps every protection: the
 * session is always renewed on sign-in, failures always show one generic message and take as long as a password
 * check, tokens always expire and are compared in constant time, and rate limits apply before any handler runs.
 *
 * @example
 * ```ts
 * // Sign in against a directory; everything else stays built in.
 * const handlers: Partial<AccountsHandlers> = {
 *   signIn: async ({ email, password }, { defaults, ...event }) =>
 *     (await ldapBind(email, password)) ? await defaults.findUser({ email }, { defaults, ...event }) : null,
 * };
 * ```
 */
export interface AccountsHandlers {
  /** Finds a user by address. Default: the store. */
  readonly findUser: (input: { readonly email: string }, event: HandlerEvent) => MaybePromise<AccountUser | null>;
  /** Creates a user; `null` when the address is taken. Default: the store. */
  readonly createUser: (input: NewUser, event: HandlerEvent) => MaybePromise<AccountUser | null>;
  /** Checks a password against a user (`null` for an unknown one). Default: `verifyPassword()`. */
  readonly verifyPassword: (
    input: { readonly user: AccountUser | null; readonly password: string },
    event: HandlerEvent,
  ) => MaybePromise<boolean>;
  /** Hashes a new password. Default: `hashPassword()` (argon2id). */
  readonly hashPassword: (input: { readonly password: string }, event: HandlerEvent) => MaybePromise<string>;
  /** The whole credential check: the user, or `null`. Default: `findUser`, then `verifyPassword`. */
  readonly signIn: (
    input: { readonly email: string; readonly password: string },
    event: HandlerEvent,
  ) => MaybePromise<AccountUser | null>;
  /** Sends the password reset link. Default: the built-in email through `sendEmail`. */
  readonly sendResetEmail: (
    input: { readonly user: AccountUser; readonly link: string },
    event: HandlerEvent,
  ) => MaybePromise<void>;
  /** Sends the address confirmation link, to `email` (a new address while it changes). */
  readonly sendVerificationEmail: (
    input: { readonly user: AccountUser; readonly email: string; readonly link: string },
    event: HandlerEvent,
  ) => MaybePromise<void>;
  /** Sends a sign-in link (the magic link provider). */
  readonly sendMagicLink: (
    input: { readonly user: AccountUser; readonly link: string },
    event: HandlerEvent,
  ) => MaybePromise<void>;
  /** Sends a one-time sign-in code (the email code provider). */
  readonly sendSignInCode: (
    input: { readonly user: AccountUser; readonly code: string },
    event: HandlerEvent,
  ) => MaybePromise<void>;
}

/**
 * Reads a `before*` hook's answer into input, errors or a refusal.
 *
 * @example
 * ```ts
 * const outcome = beforeOutcome(await hooks.beforeSignUp?.(input, event), input);
 * ```
 */
export function beforeOutcome<Input>(
  result: BeforeResult<Input>,
  input: Input,
): { readonly input: Input; readonly errors: FieldErrors | null } {
  if (result === undefined) return { input, errors: null };
  if (isFailure(result)) return { input, errors: result.errors };
  if (typeof result !== "object") return { input, errors: null };
  if (typeof result.refuse === "string") return { input, errors: { form: result.refuse } };
  if (result.errors !== undefined && Object.keys(result.errors).length > 0) return { input, errors: result.errors };
  return { input: result.input ?? input, errors: null };
}

/**
 * The redirect an `after*` hook asked for, when it is a local path; anything else is ignored, so a hook cannot
 * send visitors to another site by mistake.
 *
 * @example
 * ```ts
 * afterRedirect({ redirect: "/welcome" }); // "/welcome"
 * afterRedirect({ redirect: "https://evil.example" }); // null
 * ```
 */
export function afterRedirect(result: AfterResult): string | null {
  if (typeof result !== "object") return null;
  const to = result.redirect;
  return typeof to === "string" && isLocalPath(to) ? to : null;
}

/**
 * Whether `to` is a path on this site: starts with one `/`, no backslash, no scheme.
 *
 * @example
 * ```ts
 * isLocalPath("//evil.example"); // false
 * ```
 */
export function isLocalPath(to: string): boolean {
  return to.startsWith("/") && !to.startsWith("//") && !to.includes("\\") && !hasControl(to);
}

/** Whether `text` has a control character (a newline in a header, say). */
function hasControl(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) if (text.charCodeAt(index) < 0x20) return true;
  return false;
}
