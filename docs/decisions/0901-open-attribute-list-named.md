# 0901: An attribute list left open is named

**Status:** accepted by the lead, 2027-01-01. Closes item 2 of [0875](0875-first-hour-findings.md) (medium). No
syntax change, no new code: it stays WHIP2004.

## Problem

An attribute list may continue over lines (decision 0007), so `p(class="a" {name}` followed by `div(onclick=...)`
reads `div` as a bare attribute, and WHIP2004 "Separate attributes with a space" pointed at the `(` of `div(`, on
the line after the mistake.

## Decision

- When a WHIP2004 of a list is on a later line than the list's `(`, and that line is indented **no deeper** than the
  `(`'s own line, the message becomes "The `(` of line N is still open, so line M was read as more attributes:
  <the original message>", the span (and so the code frame) is the `(`, and the suggestion says to close the list
  with `)` where its attributes end on line N.
- A deeper line is how a deliberate multi-line list is written (`p(class="a"` then an indented `title="b"c="d")`),
  so its errors keep their message and position: there the `(` is not the problem.
- Later WHIP2004 errors of the same list on such lines only follow from the open `(`, and are dropped, so one
  mistake is one error. Errors on the following elements, once the list has closed, are reported as before.
- The error page's reason and fix say so.
