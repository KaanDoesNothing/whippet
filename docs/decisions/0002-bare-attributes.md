# 0002: Bare attributes mean `true`

**Status:** accepted, 2026-12-30

The brief's attribute table does not list valueless attributes, but `Login.whip` writes
`input(... required autofocus)` and `Users.whip` writes `dialog(modal ...)`.

**Decision:** a bare attribute name is shorthand for `name={true}`, so it is written bare (`required`).
For `aria-*` and `data-*` it writes `"true"`, following the existing rule. `({name})` remains the
shorthand for `name={name}`; the braces are what tell the two apart.
