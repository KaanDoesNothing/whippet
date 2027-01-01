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
      "An attribute list may continue over several lines, so a ( left open reads the next element as more attributes. When the problem is on a later line indented no deeper than the (, the message says which ( is still open, and points at it.",
    ],
    fix: [
      "Quote the value, or wrap the expression in braces.",
      "When the message names a ( that is still open, close the list with ) where its attributes end.",
    ],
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
    reason: [
      "A prop is written name: Type or name: Type = default. An @let is written @let name = expression.",
      "The same code reports a line of @server that is incomplete, such as a listen line without a topic, or a refresh line whose interval is missing, not a whole number, shorter than one second or longer than a day, or a second refresh line.",
      "It also reports a name a live component cannot use: one declared twice, one of the @server built-ins (ctx, t, fail, dispatch, redirect, errors, pending), or an import of the same name, which the built-in would hide everywhere in the component, template included.",
    ],
    fix: [
      "Add the missing colon, type, equals sign or value.",
      "Write refresh every followed by a whole number and s, m or h, as in refresh every 30s, once per component.",
      "Rename the declaration, or import under another name. For translations in a live component, import translate from whippet-lang/i18n: it is the same function as t.",
    ],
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
      "Some directives take no argument, such as @doctype and @whippetHead, and others take exactly one name, such as @render footer. Anything after that on the line would be silently ignored.",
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
    summary: "A call fills a slot with @slot that the component never prints with @render.",
    reason: [
      "@slot name provides content to a component, and the component prints it with @render name. Content for a slot the component does not print would never show, so a name used on the caller's side only is almost always a typo.",
      "whippet check compares the names across files: the component may be imported from another .whip file, a package or the same file (@component). A @render inside the content the component passes to another component counts too. A slot the component prints but no call fills is fine: it renders nothing. Components written in TypeScript accept any slot name, and so does a part of a compound component, whose parent reads its slots itself.",
    ],
    fix: [
      "Use the slot name the component prints; the message lists them and suggests the closest one. If the component should take the content, add @render name where it belongs.",
    ],
    unchecked: null,
    typed: true,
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
    code: "WHIP3006",
    summary: "A @style section or an imported stylesheet is not valid CSS, or its preprocessor reported an error.",
    reason: [
      "Styles are scoped to the component when it compiles, which needs a stylesheet whose blocks are closed and whose declarations sit inside rules. A block that is never closed would swallow the rest of the page's styles.",
      "@import cannot be used inside @style or a plain imported .css file: one stylesheet per page is assembled from many components, and @import only works at the very top of a stylesheet. Errors from Sass, Less and PostCSS are reported with this code too, at the line they name.",
    ],
    fix: [
      'Close the block, or move the declaration into a rule. Import other stylesheets from the template with @import "./theme.css" instead of @import inside the styles. For a preprocessor error, the message comes from the tool itself.',
    ],
    unchecked: null,
  },
  {
    code: "WHIP3007",
    summary:
      "A @style section in SCSS, Sass or Less cannot be compiled, because its preprocessor is not installed or not available.",
    reason: [
      "Whippet does not bundle Sass, Less or PostCSS. They are optional: the loader imports the one a file needs from the project, so a project that writes plain CSS installs nothing extra.",
      "compile() on its own never runs a preprocessor, because the compiler stays free of file access. Only the whippet-lang/bun loader, which whippet dev, whippet build and the bunfig.toml preload use, runs them.",
    ],
    fix: [
      "Install the package the message names, for example bun add -d sass for SCSS and Sass, or bun add -d less. If the file is compiled with compile() directly, write the section as plain CSS.",
    ],
    unchecked: null,
  },
  {
    code: "WHIP3008",
    summary: "A @for loop in a live component has no key.",
    reason: [
      "After every action the browser replaces the component's HTML with the new render and keeps what it can: focus, selection and typed text. The key tells it which element belongs to which item, so a row that moved keeps its own focus instead of handing it to its neighbour.",
    ],
    fix: [
      "Add key followed by a value that is unique per item at the end of the @for line, usually an id: @for user in users key user.id.",
    ],
    unchecked: null,
  },
  {
    code: "WHIP3009",
    summary: "Server state, a load or a prop is changed outside an action.",
    reason: [
      "Server state lives in the signed snapshot, and only the server changes it, in an action. Handlers run in the browser, and the markup, guards and loads run on every render, so a change there would be lost or would differ from one render to the next.",
    ],
    fix: [
      "Declare an action that makes the change, and call it from the handler: on:click={next()}. Loads and props cannot be changed at all; change the state they are computed from.",
    ],
    unchecked: null,
  },
  {
    code: "WHIP3010",
    summary: "A handler calls a function imported with @import.",
    reason: [
      "Handlers run in the browser, but imports are server code: the database, the file system and secrets are only there.",
    ],
    fix: ["Call the function in an action, and call the action from the handler."],
    unchecked: null,
  },
  {
    code: "WHIP3011",
    summary: "bind: names something other than server state with a t schema.",
    reason: [
      "A binding lets the browser propose a new value. The server accepts it only after checking it against the state's t schema, so state without a schema, loads, props and template values cannot be bound.",
    ],
    fix: [
      'Declare the state with a schema, for example state sort: t.UnionEnum(["name", "email"]) = "name", or bind another state.',
    ],
    unchecked: null,
  },
  {
    code: "WHIP3012",
    summary: "A handler or pending() names an action the component does not declare.",
    reason: [
      "The browser can only call the actions declared in the component's @server section, and pending() only tracks them.",
    ],
    fix: ["Fix the spelling, or declare the action with action name() in @server."],
    unchecked: null,
  },
  {
    code: "WHIP3013",
    summary: "A name is used where it has no value yet, or where it does not exist.",
    reason: [
      "The parts of a live component run at different times. The guard runs first, before state is created and before every action, so it sees props and ctx only. State is created before the first loads, and actions run before the loads, so neither sees a load. Client state exists only in the browser. pending() exists only in live components, and @children and @render are not available in one, because an action re-renders it without its caller.",
    ],
    fix: [
      "Move the code to where the value exists: a check on state belongs in an action, and a value computed from loads belongs in a load or in the markup.",
    ],
    unchecked: null,
  },
  {
    code: "WHIP3014",
    summary: "A page with @route also has @server.",
    reason: [
      "The route's loads run once per request, but an action re-renders a live component on its own, without the request that rendered the page, so the route data would be missing.",
    ],
    fix: [
      "Keep @route in the page and move the live part into its own component. Render that component from the page and pass it what it needs as props.",
    ],
    unchecked: null,
  },
  {
    code: "WHIP3015",
    summary: "Client state, a store or pending() is used in code that runs on the server.",
    reason: [
      "@let, @html, @markdown, props passed to a component, spreads and whole class or style values are computed by the server while it renders. Client state and stores change later, in the browser, where the server cannot see them, so the result would show their first value forever.",
      "Control flow (@if, @for, @match) on client values is the exception in a component with @client: it becomes a block the browser renders again whenever those values change. Inside @component, and in a live component without @client, control flow still runs on the server only.",
    ],
    fix: [
      "Use the expression where it is needed, in an element's text, an attribute, a class toggle (.name={...}) or a style property (style:name={...}). To hide or show an element, use show={...}, which the server renders correctly and the browser keeps up to date.",
    ],
    unchecked: null,
  },
  {
    code: "WHIP3016",
    summary: "Text that uses client state is not the only content of its element.",
    reason: [
      "The browser updates such text by replacing the whole text of its element. Other elements next to it, literal HTML in it, or text outside any element would be lost or could not be found.",
    ],
    fix: ["Put the text in its own element, for example span {count}, and keep that element free of other content."],
    unchecked: null,
  },
  {
    code: "WHIP3017",
    summary:
      "A transition: (or in:, out:) names a transition that does not exist, or animate: names something other than flip.",
    reason: [
      "The browser plays only the built-in transitions (fade, slide, scale, fly and blur), CSS classes with css, and your own keyframes with use. A misspelled name would otherwise do nothing, silently.",
    ],
    fix: [
      'Use one of the built-ins, transition:css="prefix" for enter and leave classes, or transition:use={name} with a defineTransition result. The only animate: is animate:flip.',
    ],
    unchecked: null,
  },
  {
    code: "WHIP3018",
    summary:
      "A transition or animate:flip is on a component call, an element has two transitions for one direction, or animate:flip is not on an item of a keyed @for.",
    reason: [
      "A transition animates one element as it enters and leaves, so it needs an element: a component call has none of its own. transition: already covers both directions, so in: or out: next to it would compete.",
      "animate:flip moves list items to their new places after an update. Only a key tells which element is which item, so it needs a keyed @for, and it goes on the element that is the item.",
    ],
    fix: [
      "Put the transition on an element inside the component, or wrap the call in an element. Use transition: for both directions, or in: and out: for different ones. Give the loop a key (@for item in items key item.id) and put animate:flip on the element directly inside it.",
    ],
    unchecked: null,
  },
  {
    code: "WHIP3019",
    summary:
      "The options of a transition are not an object literal with known names, or css or use is missing its value.",
    reason: [
      "The compiler checks each option by name and writes the options into the page, so they must be written in place as an object literal. css needs a literal class prefix in quotes, and use needs a transition in braces.",
    ],
    fix: [
      'Write the options in place, as in transition:fade={{ duration: 300 }}; a value may still come from a variable. Write transition:css="toast" and transition:use={swing}.',
    ],
    unchecked: null,
  },
  {
    code: "WHIP3020",
    summary: "An Icon names an icon that the installed icon sets do not have, or a set that is not installed.",
    reason: [
      "Icon inlines the icon's SVG when the template compiles, so a misspelled name would otherwise show nothing at all. The loader looks every name up in the Iconify set packages the project installed, such as @iconify-json/lucide, and suggests the closest name of the set.",
      "compile() on its own does not look icons up, because the compiler never reads files. The whippet-lang/bun loader, which whippet dev, whippet build and tests use, reports this code.",
    ],
    fix: [
      'Correct the name as the suggestion says, or look it up on icones.js.org. When the set is not installed, add it: bun add -d @iconify-json/lucide. A name is the set and the icon with a colon between them, as in name="lucide:check".',
    ],
    unchecked: "Only the whippet-lang/bun loader reports this code: looking an icon up reads the installed icon sets.",
  },
  {
    code: "WHIP3021",
    summary: "An Icon's name is an expression, or the Icon has no name.",
    reason: [
      "The icon is inlined when the template compiles, so its name must be known then. A name computed while the page renders could be any icon of any set, and every one of them would have to be shipped.",
    ],
    fix: [
      'Write the name in quotes, as in Icon(name="lucide:check"). When the icon depends on data, write one Icon per possible name inside @if or @match.',
    ],
    unchecked: "Only the whippet-lang/bun loader reports this code: it checks Icon calls while it inlines their icons.",
  },
  {
    code: "WHIP3025",
    summary: "The options of a fetch line are not an object literal with known names and allowed values.",
    reason: [
      "The compiler reads the options of a fetch line to decide what runs on the server and what the browser does, so their names must be written plainly. A misspelled option would otherwise be ignored without a word, and a fetch you meant to be lazy would block the page.",
      'The options are server, lazy, immediate, key, pick, default, dedupe, headers and credentials. server, lazy and immediate are true or false, dedupe is "cancel" or "defer", credentials is "same-origin", "include" or "omit", and pick lists field names in quotes.',
    ],
    fix: [
      'Write one object literal after the URL, as in fetch posts = "/api/posts", { lazy: true }, with each option by its name and a value from its list.',
    ],
    unchecked: null,
  },
  {
    code: "WHIP3026",
    summary: "A block that renders in the browser contains a component, @html, @markdown, @children or @render.",
    reason: [
      "An @if, @for or @match on client values, such as a fetch result, renders in the browser, again whenever those values change. Components, @markdown and slots are rendered by the server, and @html would put unchecked HTML into the page from browser code, so none of them can be part of such a block.",
    ],
    fix: [
      "Keep the client block to elements and text. Put the component next to the block and toggle it with show={...}, or pass the data to a component that has its own fetch line.",
    ],
    unchecked: null,
  },
  {
    code: "WHIP3030",
    summary: "A template reads emoji.name from whippet-lang/emoji, and there is no emoji of that name.",
    reason: [
      "The emoji object is typed, so a misspelled name would otherwise render nothing. The loader looks every emoji.name of a template that imports emoji up in the generated table and suggests the closest name.",
      "compile() on its own does not check emoji names. The whippet-lang/bun loader, which whippet dev, whippet build and tests use, reports this code, and whippet check reports the same mistake as a type error.",
    ],
    fix: [
      "Correct the name as the suggestion says. Names are GitHub shortcodes in camelCase (joy, smileyCat) or Unicode descriptions in camelCase (thumbsUp, partyPopper); the editor completes them after emoji.",
    ],
    unchecked:
      "Only the whippet-lang/bun loader reports this code; whippet check reports a type error (WHIP5001) instead.",
  },
  {
    code: "WHIP3031",
    summary: "An attribute is written class:name={...}, which is not how Whippet toggles a class.",
    reason: [
      "Other template languages toggle a class with class:name. In Whippet that is an ordinary attribute named class:name, so the element gets that attribute and the class never changes.",
      "This is a warning, not an error: the attribute is valid HTML, and the file still compiles.",
    ],
    fix: [
      "Write .name={...} instead. The class is added while the value is true and removed while it is false, on the server and in the browser.",
    ],
    unchecked: null,
  },
  {
    code: "WHIP3032",
    summary: "A live component uses @await.",
    reason: [
      "@await shows a value that is still loading and lets a streamed page send it later. A live component renders again after every action and sends the whole result at once, so nothing in it can arrive later.",
      "Its @server loads already finish before it renders, so there is nothing to wait for in its template.",
    ],
    fix: [
      "Use the loaded value directly: a load in @server is awaited before the component renders. To stream a slow part of the page, put the @await in the page around the live component and pass the value in as a prop.",
    ],
    unchecked: null,
  },
  {
    code: "WHIP3033",
    summary: "A children: line names something that is not an imported component, or is in a live component.",
    reason: [
      "children: A | B lists the components a compound component's content is made of. Each name must be a component imported from its .whip file, so the content's calls can be recognised and typed.",
      "A live component cannot have one: an action re-renders it without its caller, so it would have no content to read parts from.",
    ],
    fix: [
      'Import each part with @import Name from "./Name.whip". In a live component, pass the data as a prop instead, or move the parts into a component without @server.',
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
    code: "WHIP4002",
    summary: "A @style section contains {expression} interpolation.",
    reason: [
      "Styles are compiled once and shared by every render of the component, so they cannot depend on props or data. A value put into CSS from a request could also end a rule and inject styles of its own.",
    ],
    fix: [
      'Set the dynamic value on the element with a style: property, for example .bar(style:width="{percent}%"), or set a CSS custom property there and read it in the stylesheet with var(--name).',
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
    code: "WHIP5004",
    summary: "A live component renders another live component.",
    reason: [
      "A live component renders again after every action. A live component inside it would be created anew each time and lose its state, so the server refuses it, and whippet check reports it at the call when the imported component is live.",
    ],
    fix: [
      "Render the inner component next to the outer one, for example both from the page, or remove @server from one of them.",
    ],
    unchecked: null,
    typed: true,
  },
  {
    code: "WHIP5005",
    summary: "A store line names an import that is not a store.",
    reason: [
      "A store line lets browser code read and change a shared value. Only values made with store(name, initial) from whippet-lang/client have the data the browser needs, so whippet check proves the import is one.",
    ],
    fix: [
      "Declare the store in a TypeScript module with store(...) and import it, or use client state (state name = value) for a value only this component needs.",
    ],
    unchecked: null,
    typed: true,
  },
  {
    code: "WHIP5006",
    summary: "transition:use names a value that is not a defineTransition result.",
    reason: [
      "A custom transition is data the server writes into the page: keyframes and timing, checked once by defineTransition from whippet-lang/client. Any other value could hold functions or shapes the browser cannot play, so whippet check proves it is one.",
    ],
    fix: [
      "Declare the transition in a TypeScript module with defineTransition({ keyframes, duration, easing }) and import it.",
    ],
    unchecked: null,
    typed: true,
  },
  {
    code: "WHIP5007",
    summary: "A component call in the content of a compound component is not one of its parts.",
    reason: [
      "A component with a children: line renders the calls of the listed components itself. Other content shows only where it writes plain @children; when it has none, any other component call written directly in its content would never show, so whippet check reports it at the call.",
    ],
    fix: [
      "Use one of the parts the component lists in its children: line, or put the component inside a part's content, where it renders as usual.",
    ],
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
    code: "WHIP6008",
    summary: "An expression in a @markdown block sits in a link or image URL, or another place it cannot go.",
    reason: [
      "A @markdown block is rendered when the template compiles, and each {expression} is filled in, escaped, when the page renders. In text, alt text and titles that is safe. In a link or image URL a value could change where the link goes, for example to a javascript: URL, and the check that template attributes get cannot run on Markdown that was rendered before the value existed. A code fence's language name is part of the element, not text, so it cannot hold a value either.",
    ],
    fix: [
      "Write the link as an element outside the block, as in a(href={url}) Open, where the URL is checked when the page renders. Keep values in the text of the block.",
    ],
    unchecked: null,
  },
  {
    code: "WHIP6009",
    summary: "A :shortcode: in Markdown names no emoji, with markdown.emoji on.",
    reason: [
      "With markdown.emoji, every word between colons, such as :tada:, becomes an emoji. A shortcode that matches none stays as written, which is easy to miss in a long page, so the compiler warns and suggests the closest name.",
    ],
    fix: [
      "Correct the shortcode as the suggestion says. GitHub shortcodes (:tada:, :+1:, :smiley_cat:) and camelCase names (:partyPopper:, :thumbsUp:) both work. Text that only looks like a shortcode can go in a code span: `:not-an-emoji:`.",
    ],
    unchecked: null,
  },
  {
    code: "WHIP9001",
    summary: "The template uses a feature that is designed but not built yet.",
    reason: [
      "A feature that is part of the design but not built yet reports this code, with the milestone that brings it. Milestone 6 built the last client features that used it (@client, show, dialog(modal), $event and handlers that do more than call one action), so no feature reports it now; the code stays reserved for future features.",
    ],
    fix: ["Remove the feature until the milestone the message names, or follow the message's suggestion."],
    unchecked:
      "No feature reports this code at the moment; it stays reserved for features that are designed but not built.",
  },
];
