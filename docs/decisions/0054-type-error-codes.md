# 0054: Codes for type errors

**Status:** accepted, 2026-12-30

TypeScript diagnostics need Whippet codes so they print like every other diagnostic and have a docs page.

New range **5xxx: type errors found by `whippet check`.**

- **WHIP5001 Type error:** any TypeScript error, with TypeScript's message and `(TSnnnn)` appended. Shadow-only names
  in messages are cleaned up (`$$Props` reads `Props`).
- **WHIP5002 Unknown prop:** an excess property on a component call (TS2353, TS2561, or "not assignable to type
  never" for a component without props), at the misspelled name: `StatTile has no prop named "lable".`, with
  `Did you mean "label"?` when TypeScript has a suggestion.
- **WHIP5003 Missing required prop:** TS2741, TS2739 or TS2740 anywhere in the message chain of a component call, at
  the component name: `StatTile is missing the required prop "label".`

**WHIP3002 Missing @match case**, reserved in milestone 1, is now reported: what is left in the `default` branch of a
`@match` without `@default`, at the subject: `This @match does not handle "refunded".` When the leftover type is
wide (`string`, `number`, `object`, `unknown`, `any` and the like), nothing is reported. The brief asks for every
member of a union, and a string has no finite list of cases.

TypeScript reports the first problem of an object literal argument, so a call with both an unknown and a missing
prop reports the unknown one; the missing one shows once the name is fixed.
