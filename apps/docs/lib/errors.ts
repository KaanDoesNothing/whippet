/**
 * The words on each error page. The failing and fixed examples live next to the pages as
 * `src/samples/errors/WHIPnnnn.whip` and `WHIPnnnn.fixed.whip` (`.md` for the Markdown codes, WHIP6xxx); the
 * build compiles both and checks that the first reports this code and the second reports no errors.
 */
import type { DiagnosticCode } from "../../../packages/whippet/src/compiler/diagnostics";

export interface ErrorDoc {
  readonly code: DiagnosticCode;
  /** One sentence, used in the error index and as the page description. */
  readonly summary: string;
  /** Why the compiler refuses the code. Plain text paragraphs. */
  readonly reason: readonly string[];
  /** How to fix it. Plain text paragraphs. */
  readonly fix: readonly string[];
  /**
   * `null` when the build checks the examples against the compiler. Otherwise the reason it cannot yet,
   * shown on the page so readers know the example is unconfirmed.
   */
  readonly unchecked: string | null;
  /** Set when only `whippet check` reports the code, because finding it needs type information. */
  readonly typed?: true;
}

export const errorDocs: readonly ErrorDoc[] = [
  {
    code: "WHIP1001",
    summary: "A line is indented with a tab.",
    reason: [
      "Indentation decides which element contains which. Tabs have no fixed width, so the same file could mean different things in different editors.",
    ],
    fix: ["Indent with two spaces per level. Most editors can convert tabs to spaces for .whip files."],
    unchecked: null,
  },
  {
    code: "WHIP1002",
    summary: "A line is indented by a number of spaces that is not a multiple of two.",
    reason: ["Each level of nesting is exactly two spaces. Three spaces is neither one level nor two."],
    fix: ["Indent by two spaces for each level of nesting."],
    unchecked: null,
  },
  {
    code: "WHIP1003",
    summary: "A line is indented more than its context allows.",
    reason: [
      "A line may be indented one level deeper than the line before it, and only below something that can hold content. Jumping two levels, or indenting the first line of a section, leaves the line without a parent.",
    ],
    fix: ["Indent the line one level below the element it belongs to, or remove the extra indentation."],
    unchecked: null,
  },
  {
    code: "WHIP1004",
    summary: "A bracket or string is opened and never closed.",
    reason: [
      "Attribute lists and expressions may continue over several lines until their brackets close. When the file ends first, the compiler cannot tell where the list or expression was meant to end.",
    ],
    fix: ["Close the bracket or quote. The code frame points at the opening character."],
    unchecked: null,
  },
  {
    code: "WHIP2001",
    summary: "A line starts with @ but names no known directive.",
    reason: [
      "Lines that start with @ are directives such as @if, @for or @props. A misspelled directive would otherwise be printed as text.",
    ],
    fix: [
      "Check the spelling against the reference. To print a literal @ at the start of a line, use a text line: | @home.",
    ],
    unchecked: null,
  },
  {
    code: "WHIP2002",
    summary: "A section such as @props comes after markup, or appears twice.",
    reason: ["Sections come in a fixed order, each at most once: @import, @props, @server, @client, then markup."],
    fix: ["Move the section above the markup, and merge repeated sections into one."],
    unchecked: null,
  },
  {
    code: "WHIP2003",
    summary: "An element or component name is missing or not allowed.",
    reason: [
      "A markup line starts with an element name, a .class or #id, a capitalized component name, a pipe for text, or a directive. Component names, including those declared with @component, start with a capital letter, which is how the compiler tells them from HTML elements.",
    ],
    fix: [
      "Capitalize the component name and use the same name where it is called. To start a line with text or literal HTML, put a pipe first.",
    ],
    unchecked: null,
  },
  {
    code: "WHIP2004",
    summary: "An attribute is written in a form the compiler does not understand.",
    reason: [
      'Attribute values are either a quoted string, such as href="/x", or an expression in braces, such as href={url}. A bare word after = is neither.',
    ],
    fix: ["Quote the value, or wrap the expression in braces."],
    unchecked: null,
  },
  {
    code: "WHIP2005",
    summary: "An expression in braces is not valid TypeScript.",
    reason: [
      "Everything between { and } is TypeScript. The compiler parses it to find out where it runs and which values it uses, so it must be complete.",
    ],
    fix: [
      "Complete the expression. To print a literal brace, write \\{ instead. The message after the code includes the TypeScript parser's own explanation.",
    ],
    unchecked: null,
  },
  {
    code: "WHIP2006",
    summary: "An @for line does not have the form @for item in items.",
    reason: [
      "A loop names the item, optionally an index, the list after in, and optionally a key: @for user, index in users key user.id.",
    ],
    fix: ["Add the missing in, or the missing name or list."],
    unchecked: null,
  },
  {
    code: "WHIP2007",
    summary: "@else, @empty, @case or @default appears without the block it belongs to.",
    reason: [
      "@else continues an @if, @empty continues an @for, and @case and @default belong inside an @match. On their own they have nothing to attach to.",
    ],
    fix: ["Put the branch directly after its @if or @for, at the same indentation, or inside its @match."],
    unchecked: null,
  },
  {
    code: "WHIP2008",
    summary: "A declaration in @props, or an @let, is missing its name, type or value.",
    reason: ["A prop is written name: Type or name: Type = default. An @let is written @let name = expression."],
    fix: ["Add the missing colon, type, equals sign or value."],
    unchecked: null,
  },
  {
    code: "WHIP2009",
    summary: "An @import line is not a valid ES import statement.",
    reason: [
      "Everything after @ is a standard import statement, including import type. Default imports of .whip files are components.",
    ],
    fix: ['Write it as you would in TypeScript, for example @import { date } from "../format".'],
    unchecked: null,
  },
  {
    code: "WHIP2010",
    summary: "A directive is missing what it needs, such as the condition of an @if.",
    reason: [
      "@if and @else if need a condition, @for a loop, @match a value and at least one @case, @let a name and value, and @slot and @render a slot name. Without it, the compiler cannot tell what the directive should do.",
    ],
    fix: ["Add the missing condition, value or name after the directive. The suggestion shows the expected form."],
    unchecked: null,
  },
  {
    code: "WHIP2011",
    summary: "A line has text where the compiler expects nothing more.",
    reason: [
      "Some directives take no argument, such as @children and @doctype, and others take exactly one name, such as @slot footer. Anything after that on the line would be silently ignored.",
    ],
    fix: ["Remove the extra text, or move content to the indented lines below."],
    unchecked: null,
  },
  {
    code: "WHIP3001",
    summary: "The same attribute is written twice on one element.",
    reason: ["HTML keeps only one value per attribute, so the second one would silently win or be lost."],
    fix: ["Remove one of them. To combine classes, use the .class shorthand or a conditional class."],
    unchecked: null,
  },
  {
    code: "WHIP3002",
    summary: "An @match does not handle every member of a union type.",
    reason: [
      "When the value of an @match is a union, such as an order status, every member needs an @case or there must be an @default. Otherwise a new status would render nothing.",
    ],
    fix: ["Add an @case for each missing value, or an @default."],
    unchecked: null,
    typed: true,
  },
  {
    code: "WHIP3003",
    summary: "@render or @slot names a slot that does not exist.",
    reason: [
      "@slot name provides content to a component, and the component prints it with @render name. A name used on one side only is almost always a typo.",
    ],
    fix: ["Use the same slot name in the component and in the call."],
    unchecked: "Slot names are not checked across files yet. whippet check will report this in a later milestone.",
  },
  {
    code: "WHIP3004",
    summary: "A void element such as input, img or br has text or children.",
    reason: [
      "Void elements have no closing tag in HTML, so they cannot contain anything. A browser would move the content after the element, which is rarely what was meant.",
    ],
    fix: ["Move the content next to the element, for example into a label around an input."],
    unchecked: null,
  },
  {
    code: "WHIP3005",
    summary: "A file outside a pages/ directory has a @route section.",
    reason: [
      "@route describes what a request passes to a page: path parameters, the query string and data loaded per request. Only pages have a request of their own, and a file is a page when it lives in a pages/ directory, such as app/pages/users/[id].whip.",
      "A component elsewhere is rendered by its parent, so it cannot have route data. Its data comes in through @props.",
    ],
    fix: [
      "Move the file into the pages/ directory if it is a page. If it is a component, remove @route and declare the data as props, which the page passes in.",
    ],
    unchecked: null,
  },
  {
    code: "WHIP4001",
    summary: "An expression is used inside a script element, a style element or an on* attribute.",
    reason: [
      "Values inside scripts, styles and inline event handlers cannot be escaped safely, so one wrong value turns into code that runs in the browser.",
    ],
    fix: [
      "Put the value in a data-* attribute and read it from a script file, or use a style: property for a single style value.",
    ],
    unchecked: null,
  },
  {
    code: "WHIP5001",
    summary: "An expression or a TypeScript file has a type error, found by whippet check.",
    reason: [
      "whippet check type-checks every expression in its real scope, with the types of props, @let names, loop variables and imports. The message is TypeScript's own, and its TS code is at the end.",
      "The Bun loader does not type-check, so a file with a type error still compiles. It fails when it runs, or renders the wrong thing.",
    ],
    fix: ["Fix the expression the way TypeScript suggests. Here, a number has no toUpperCase method."],
    unchecked: null,
    typed: true,
  },
  {
    code: "WHIP5002",
    summary: "A component call passes a prop the component does not declare.",
    reason: [
      "A component's props are its @props lines, or the parameters of an @component. A prop it does not declare is ignored when it renders, so a misspelled name silently loses its value.",
    ],
    fix: ["Use one of the declared names. When the name is close to a declared one, the message suggests it."],
    unchecked: null,
    typed: true,
  },
  {
    code: "WHIP5003",
    summary: "A component call leaves out a prop that has no default value.",
    reason: [
      "A prop without a default value, whose type does not allow undefined, must be passed. Without it the component would render undefined.",
    ],
    fix: ["Pass the prop, or give it a default value in the component's @props."],
    unchecked: null,
    typed: true,
  },
  {
    code: "WHIP6001",
    summary: "The YAML frontmatter of a Markdown file is not closed, not valid YAML, or not a mapping.",
    reason: [
      "The frontmatter is the YAML between a --- first line and the next --- line. It becomes the page's frontmatter export and is checked against the collection's schema, so it must be a mapping of names to values.",
    ],
    fix: [
      "Close the frontmatter with a line holding only ---, write one name: value pair per line, and quote values that contain a colon followed by a space.",
    ],
    unchecked: null,
  },
  {
    code: "WHIP6002",
    summary: "An entry in a Markdown file's imports map is not a component name with a file path.",
    reason: [
      "The imports map in the frontmatter makes components available to :: directives. Each key becomes an import name, so it must be a component name, which starts with a capital letter, and each value must be the file to import.",
    ],
    fix: ["Write one Name: ./path/Name.whip pair per line, indented below imports:."],
    unchecked: null,
  },
  {
    code: "WHIP6003",
    summary: "A line starting with :: in a Markdown file is not a valid component directive.",
    reason: [
      "A line that starts with :: calls a component: ::Name or ::Name(attributes), with the name right after :: and nothing after the closing parenthesis. Component names start with a capital letter.",
    ],
    fix: [
      "Write the name right after ::. To pass Markdown to the component, put it on the lines below the directive, indented two spaces.",
    ],
    unchecked: null,
  },
  {
    code: "WHIP6004",
    summary: "A :: directive calls a component the Markdown file does not import.",
    reason: [
      "Markdown files import nothing automatically, so a misspelled or forgotten component is caught when the file compiles instead of failing on a request.",
    ],
    fix: ["Add the component to the imports map in the frontmatter, or fix the spelling of its name."],
    unchecked: null,
  },
  {
    code: "WHIP6005",
    summary: "A :: directive uses a class toggle, style:, on: or bind: attribute.",
    reason: [
      "A directive passes props to a component. Class toggles, style: properties, event handlers and bindings describe elements, so they have no meaning on a component called from Markdown.",
    ],
    fix: ['Pass a plain prop, such as tone="warning", and let the component decide how to render it.'],
    unchecked: null,
  },
  {
    code: "WHIP6006",
    summary: "The code highlighter failed on a fenced code block, which is shown without highlighting.",
    reason: [
      "Code blocks that name a language are highlighted when the Markdown compiles. When the highlighter throws, usually because it does not know the language, the block is shown as plain escaped code and this warning says why.",
    ],
    fix: ["Fix the language name after the opening fence, or register the language with the highlighter."],
    unchecked: null,
  },
  {
    code: "WHIP6007",
    summary: "A Markdown link or image uses a URL scheme that is not allowed, so it was replaced.",
    reason: [
      "A javascript: or similar URL runs code when the link is followed. Markdown URLs pass the same allow list as template attributes: http, https, mailto, tel, sms, relative URLs and raster data: images. Anything else becomes a link that goes nowhere.",
    ],
    fix: ["Link to an http or https URL, or a relative path."],
    unchecked: null,
  },
  {
    code: "WHIP9001",
    summary: "The template uses a feature that is designed but not built yet.",
    reason: [
      "Live features such as @server, @client, on:, bind:, show and pending are part of the design but arrive in later milestones. The message names the milestone.",
    ],
    fix: ["Remove the feature for now, or render that part on the server with the static features."],
    unchecked: null,
  },
];
