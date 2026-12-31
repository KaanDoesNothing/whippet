/**
 * The API reference, generated from the TypeScript types and TSDoc of `whippet-lang` (decision 0333), as the brief
 * asks ("API reference is generated from TSDoc"). The TypeScript compiler API reads each public entry point named in
 * the package's `exports`, so the reference lists exactly what an application can import, with the words written
 * next to the code. Nothing here is written by hand; a public export without TSDoc or an `@example` fails the build.
 */
import ts from "typescript";
import { join, relative } from "node:path";
import { apiEntries } from "./api-pages";
import { REPO_ROOT } from "./paths";

/** One exported name of an entry point. */
export interface ApiMember {
  readonly name: string;
  readonly kind: "function" | "class" | "interface" | "type" | "const";
  /** The declaration as TypeScript: a signature, an interface's members or a type alias. */
  readonly signature: string;
  /** The TSDoc text, Markdown-style: `code` spans and `{@link Name}` as written. */
  readonly doc: string;
  /** The code of each `@example` tag, without its fence. */
  readonly examples: readonly string[];
  /** The file that declares it, relative to the repository root. */
  readonly source: string;
}

/** One entry point, such as `whippet-lang/elysia`. */
export interface ApiModule {
  readonly specifier: string;
  readonly members: readonly ApiMember[];
}

/** One option of the plugin, with the options nested inside it. */
export interface ApiOption {
  readonly name: string;
  readonly optional: boolean;
  /** The type as written in the declaration, such as `LiveOptions` or `boolean`. */
  readonly type: string;
  readonly doc: string;
  readonly children: readonly ApiOption[];
}

const PACKAGE = join(REPO_ROOT, "packages/whippet");

let cached: ts.Program | null = null;

/** One program over every entry point, shared by both references: building it takes a few seconds. */
function program(): ts.Program {
  if (cached !== null) return cached;
  const files = apiEntries().map((entry) => entry.file);
  const config = ts.getParsedCommandLineOfConfigFile(
    join(REPO_ROOT, "tsconfig.json"),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
        throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
      },
    },
  );
  if (config === undefined) throw new Error("Could not read the repository's tsconfig.json");
  cached = ts.createProgram({ rootNames: files, options: config.options });
  return cached;
}

/** The code of an `@example` tag without its Markdown fence. */
function exampleCode(text: string): string {
  return text
    .replace(/^\s*```\w*\n/, "")
    .replace(/\n?```\s*$/, "")
    .trim();
}

/** Removes the body of a function or class from its source text, keeping the signature. */
function declarationText(node: ts.Node, file: ts.SourceFile): string {
  const text = node.getText(file);
  if (ts.isFunctionDeclaration(node) && node.body)
    return text.slice(0, node.body.getStart(file) - node.getStart(file)).trim() + ";";
  if (ts.isClassDeclaration(node)) return `class ${node.name?.text ?? ""}`;
  if (ts.isVariableDeclaration(node)) return `const ${node.name.getText(file)}`;
  return text;
}

function kindOf(node: ts.Node): ApiMember["kind"] | null {
  if (ts.isFunctionDeclaration(node)) return "function";
  if (ts.isClassDeclaration(node)) return "class";
  if (ts.isInterfaceDeclaration(node)) return "interface";
  if (ts.isTypeAliasDeclaration(node)) return "type";
  if (ts.isVariableDeclaration(node)) return "const";
  return null;
}

/** TSDoc of a symbol: its text and its `@example` tags. */
function docOf(symbol: ts.Symbol, checker: ts.TypeChecker): { doc: string; examples: string[] } {
  return {
    doc: ts.displayPartsToString(symbol.getDocumentationComment(checker)).trim(),
    examples: symbol
      .getJsDocTags(checker)
      .filter((tag) => tag.name === "example")
      .map((tag) => exampleCode(ts.displayPartsToString(tag.text))),
  };
}

function member(name: string, exported: ts.Symbol, checker: ts.TypeChecker): ApiMember | null {
  const symbol = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
  const declaration = symbol.declarations?.[0];
  if (declaration === undefined) return null;
  const kind = kindOf(declaration);
  if (kind === null) return null;
  const file = declaration.getSourceFile();
  // `export default plugin` documents the export, not the variable: prefer the export's own TSDoc when it has one.
  const own = exported === symbol ? null : docOf(exported, checker);
  const { doc, examples } = own !== null && own.doc !== "" ? own : docOf(symbol, checker);
  let signature = declarationText(declaration, file);
  if (kind === "const") signature += `: ${checker.typeToString(checker.getTypeOfSymbol(symbol))}`;
  if (kind === "function") {
    // Overloads: every declaration with a signature, without bodies.
    signature = (symbol.declarations ?? []).map((node) => declarationText(node, file)).join("\n");
  }
  return {
    name,
    kind,
    signature,
    doc,
    examples,
    source: relative(REPO_ROOT, file.fileName).replaceAll("\\", "/"),
  };
}

/**
 * Every public entry point of `whippet-lang` and the companion packages, and its exports, sorted by name. Throws,
 * listing them, when an export has no TSDoc or no `@example`: CLAUDE.md requires both of every public export, and
 * the reference would show an empty entry.
 *
 * @example
 * const modules = apiReference();
 * modules.find((m) => m.specifier === "whippet-lang/elysia")?.members.map((m) => m.name); // ["BaseOptions", ...]
 */
export function apiReference(): ApiModule[] {
  const entries = apiEntries();
  const built = program();
  const checker = built.getTypeChecker();
  const undocumented: string[] = [];
  const modules = entries.map(({ specifier, file }): ApiModule => {
    const source = built.getSourceFile(file);
    const moduleSymbol = source === undefined ? undefined : checker.getSymbolAtLocation(source);
    if (moduleSymbol === undefined) throw new Error(`Could not read the exports of ${specifier}`);
    const members = checker
      .getExportsOfModule(moduleSymbol)
      .flatMap((exported) => {
        const found = member(exported.name, exported, checker);
        if (found === null) return [];
        if (found.doc === "") undocumented.push(`${specifier}: ${found.name} (${found.source})`);
        else if (found.examples.length === 0)
          undocumented.push(`${specifier}: ${found.name} has no @example (${found.source})`);
        return [found];
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    return { specifier, members };
  });
  if (undocumented.length > 0) throw new Error(`Public exports without TSDoc:\n${undocumented.join("\n")}`);
  return modules;
}

/** The object types a declared type names, for options that hold more options, such as `LiveOptions | false`. */
function objectParts(type: ts.Type): ts.Type[] {
  const parts = type.isUnion() ? type.types : [type];
  return parts.filter((part) => {
    const declaration = part.getSymbol()?.declarations?.[0];
    // Only the package's own option interfaces are expanded; functions and library types stay one line.
    return (
      declaration !== undefined &&
      ts.isInterfaceDeclaration(declaration) &&
      declaration.getSourceFile().fileName.replaceAll("\\", "/").startsWith(PACKAGE.replaceAll("\\", "/"))
    );
  });
}

function options(type: ts.Type, checker: ts.TypeChecker, depth: number): ApiOption[] {
  return checker.getPropertiesOfType(type).map((property): ApiOption => {
    const declaration = property.declarations?.[0];
    const typeNode = declaration !== undefined && ts.isPropertySignature(declaration) ? declaration.type : undefined;
    const propertyType = checker.getTypeOfSymbol(property);
    const nested = depth < 2 ? objectParts(propertyType.getNonNullableType()) : [];
    return {
      name: property.name,
      optional: (property.flags & ts.SymbolFlags.Optional) !== 0,
      type: typeNode?.getText() ?? checker.typeToString(propertyType),
      doc: ts.displayPartsToString(property.getDocumentationComment(checker)).trim(),
      children: nested.flatMap((part) => options(part, checker, depth + 1)),
    };
  });
}

/**
 * Every key of `whippet.config.ts`: the plugin's options (`BaseOptions` and the context options) and the project
 * keys `loadConfig` applies (`ProjectOptions`: `modules`, `extends`), each with its type and TSDoc, and the options
 * nested inside (`live`, `session`, `securityHeaders`, ...), two levels deep.
 *
 * @example
 * optionsReference().find((option) => option.name === "secret")?.type; // "string | readonly string[]"
 */
export function optionsReference(): ApiOption[] {
  const built = program();
  const checker = built.getTypeChecker();
  const typeOf = (path: string, name: string): ts.Type => {
    const source = built.getSourceFile(join(PACKAGE, path));
    const moduleSymbol = source === undefined ? undefined : checker.getSymbolAtLocation(source);
    if (moduleSymbol === undefined) throw new Error(`Could not read ${path}`);
    const symbol = checker.getExportsOfModule(moduleSymbol).find((exported) => exported.name === name);
    if (symbol === undefined) throw new Error(`${path} does not export ${name}`);
    return checker.getDeclaredTypeOfSymbol(symbol);
  };
  const all = [
    ...options(typeOf("src/elysia.ts", "ContextOptions"), checker, 1),
    ...options(typeOf("src/elysia.ts", "BaseOptions"), checker, 1),
    ...options(typeOf("src/config.ts", "ProjectOptions"), checker, 1),
  ];
  // `context` and `identity` become optional while the app's Context has no required field (decision 0030).
  return all.map((option) =>
    option.name === "context" || option.name === "identity" ? { ...option, optional: true } : option,
  );
}
