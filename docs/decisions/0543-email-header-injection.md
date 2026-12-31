# 0543: Header injection protection for email

**Status:** accepted, 2026-12-30. Part of [0540](0540-email-entry-and-config.md).

Email headers are lines; a value with a line break can add a header (`Bcc:`) or end the headers early. Values often
come from forms (a name, an address), so the checks are not optional and have no switch.

- **No CR, LF or NUL** in any address, display name, subject or extra header value. A `TypeError` names the field:
  `whippet: email: the subject contains a line break. Remove carriage returns and line feeds from it.`
- **Addresses** are `local@domain`: a dot-atom local part of at most 64 characters (quoted local parts are legal but
  unused and easy to get wrong), a host name of at least two labels, 254 characters at most. Domains must be ASCII;
  the message asks for the `xn--` form. IP-literal domains are refused.
- **Names** of at most 200 characters, written as they are when they need no quoting, quoted with escapes when they
  contain specials, and RFC 2047 encoded when they are not ASCII.
- **Extra headers** have names of letters, digits and dashes; the ones the message writes itself (`From`, `To`, `Cc`,
  `Bcc`, `Reply-To`, `Subject`, `Date`, `Message-ID`, `MIME-Version`, `Content-*`, `Sender`, `Return-Path`) are
  refused, so they cannot be duplicated or contradicted.
- **Subjects** are at most 500 characters and not empty.
- SMTP commands only carry checked addresses, and AUTH values are base64, so the protocol itself cannot be injected
  either.
