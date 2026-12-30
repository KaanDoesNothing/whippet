/**
 * The Whippet compiler. Pure: source text in, code and diagnostics out. No file access, no global state.
 *
 * OWNER: codegen agent. This file is the public contract other packages build against; the signature
 * below is fixed for milestone 1. The body is a placeholder until parser and codegen are wired in.
 */
import type { Diagnostic } from "./diagnostics";

export type { Diagnostic, DiagnosticCode, Position, Span } from "./diagnostics";

/** Options for {@link compile}. */
export interface CompileOptions {
  /** Path shown in diagnostics, for example `views/Login.whip`. */
  readonly filename: string;
  /** Stable component id, the project-relative path without extension, for example `examples/admin/views/Login`. */
  readonly id: string;
  /** `true` in development: adds readable output and source comments. Defaults to `false`. */
  readonly dev?: boolean;
}

/** Result of {@link compile}. `code` is an ES module (JavaScript); it is empty when any error occurred. */
export interface CompileResult {
  readonly code: string;
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * Compiles one `.whip` file to an ES module.
 *
 * @example
 * ```ts
 * const { code, diagnostics } = compile("h1 Hello {name}", { filename: "Hello.whip", id: "views/Hello" });
 * ```
 */
export function compile(source: string, options: CompileOptions): CompileResult {
  void source;
  void options;
  throw new Error("compile() is not wired up yet");
}
