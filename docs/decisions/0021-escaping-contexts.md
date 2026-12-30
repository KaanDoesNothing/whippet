# 0021: Escaping contexts in the runtime

**Status:** accepted, 2026-12-30

The brief asks for escaping by context: text, quoted attributes, URLs, inline styles and JSON. These are the
details. All of it lives in `packages/whippet/src/server/` and is used through `whippet-lang/runtime`.

## Text and quoted attributes

`& < > " '` are replaced by entities. `null` and `undefined` show nothing; every other value is shown as
`String(value)`. All attributes are written with double quotes.

## URL attributes

`href`, `src`, `action`, `formaction`, `cite`, `data`, `poster`, `background`, `codebase`, `classid`, `archive`,
`longdesc`, `lowsrc`, `dynsrc`, `icon`, `manifest`, `profile`, `usemap` and `xlink:href` hold one URL;
`srcset`, `imagesrcset` (comma lists) and `ping` (space list) hold several. Names are compared without case.

- The scheme is checked against an **allow list**: `http`, `https`, `mailto`, `tel`, `sms`, plus `data:` for
  base64 raster images (`png`, `gif`, `jpeg`, `webp`, `avif`, `bmp`, `x-icon`; never SVG). A block list misses
  schemes browsers add later. URLs without a scheme are relative and allowed.
- The check sees the URL as the browser does: tabs and line breaks anywhere are removed, and leading control
  characters and spaces are ignored, so `" java\tscript:"` is caught.
- A failing value is replaced by `about:invalid#whippet-unsafe-url`, not dropped, so the element keeps its shape
  and the problem is visible in the HTML.
- Literal attribute text from the template is written as the author wrote it (decision 0022), so the browser
  decodes its character references. For an interpolated URL such as `href="&#106;{rest}"`, the check first
  decodes numeric references and every named reference for an ASCII character. Other named references cannot
  produce a scheme character, so they are left alone. Dynamic values are always escaped, so a value cannot hide a
  scheme behind references.

## Styles

`style:prop={value}` and an interpolated or dynamic `style` attribute are checked after the same decoding. A value
is dropped (the property, or the whole dynamic declaration list) when it contains `{`, `}`, `<`, `>`, `\`, a CSS
comment, a control character or line break, unbalanced quotes or parentheses, `expression(`, `-moz-binding`,
`behavior:`, `javascript:`, `vbscript:` or `@import`, or a `url()` whose URL fails the URL check. A single property
value may not contain `;`. Backslashes are rejected outright, because CSS escapes can spell any of the words above.
`null`, `undefined` and `false` leave the property out.

## JSON

`json(value)` escapes `<`, `>`, `&`, U+2028 and U+2029 as `\uXXXX`, so the result is safe inside `<script>` and
inside an attribute. Values without a JSON form become `null`. Snapshots use it from milestone 3.

## Compile errors

Dynamic content inside `script` and `style` elements (interpolation, `@html`, component calls, `@children`,
`@render`), and dynamic values for `on*` attributes and `srcdoc`, are WHIP4001. Literal values are allowed: they
are part of the template, like the rest of the author's code.

## Spreads

A spread's keys come from data, so the runtime checks them. A name containing whitespace, quotes, `<`, `>`, `/`,
`=`, a backtick or a control character throws a `TypeError`, and so does a value for an `on*` or `srcdoc` name
(`null`, `undefined` and `false` are fine, because nothing is written). Throwing makes a bug visible instead of
silently changing the page. Only own enumerable string keys are read, and merging uses a `Map`, so `__proto__`
and inherited keys cannot pollute anything. A spread's `class` joins the element's classes and its `style` the
element's styles; for other names the last value wins.
