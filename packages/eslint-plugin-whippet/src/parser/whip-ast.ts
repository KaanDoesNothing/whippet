/**
 * The Whippet syntax tree types this parser reads, from `whippet-lang/compiler`.
 */
import type { ast } from "whippet-lang/compiler";

export type File = ast.File;
export type MarkupNode = ast.MarkupNode;
export type Code = ast.Code;
export type Template = ast.Template;
export type AttributeNode = ast.AttributeNode;
export type Span = ast.File["span"];
export type Prop = ast.Prop;
