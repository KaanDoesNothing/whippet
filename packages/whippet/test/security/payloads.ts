/**
 * Known cross-site scripting payloads, after the OWASP XSS filter evasion cheat sheet, grouped by the
 * context they attack.
 */

/** Payloads aimed at HTML text and quoted attributes. */
export const MARKUP = [
  `<script>alert(1)</script>`,
  `<img src=x onerror=alert(1)>`,
  `<svg/onload=alert(1)>`,
  `"><script>alert(1)</script>`,
  `'><script>alert(1)</script>`,
  `" onmouseover="alert(1)`,
  `' onmouseover='alert(1)`,
  `\` onmouseover=alert(1) \``,
  `</title><script>alert(1)</script>`,
  `</textarea><script>alert(1)</script>`,
  `<!--<script>alert(1)//-->`,
  `<iframe src="javascript:alert(1)">`,
  `&lt;script&gt;alert(1)&lt;/script&gt;`,
  `<<script>alert(1);//<</script>`,
  `<scr<script>ipt>alert(1)</scr</script>ipt>`,
  `<a href="javascript&colon;alert(1)">x</a>`,
  "<IMG SRC=\"jav&#x09;ascript:alert('XSS');\">",
  `<body onload!#$%&()*~+-_.,:;?@[/|]^\`=alert(1)>`,
];

/** URLs that run script or show attacker HTML, including the usual obfuscations. */
export const UNSAFE_URLS = [
  "javascript:alert(1)",
  "JaVaScRiPt:alert(1)",
  "JAVASCRIPT:alert(1)",
  " javascript:alert(1)",
  "\u0001javascript:alert(1)",
  "\u0000\u001f javascript:alert(1)",
  "\tjavascript:alert(1)",
  "java\tscript:alert(1)",
  "java\nscript:alert(1)",
  "java\rscript:alert(1)",
  "javascript\t:alert(1)",
  "vbscript:msgbox(1)",
  "VBScript:msgbox(1)",
  "livescript:alert(1)",
  "data:text/html,<script>alert(1)</script>",
  "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==",
  "DATA:text/html,<script>alert(1)</script>",
  "data:image/svg+xml,<svg onload=alert(1)>",
  "data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+",
  "data:application/javascript,alert(1)",
  "data:image/png;base64,AAAA<script>",
  "file:///etc/passwd",
  "blob:https://evil.example/uuid",
  "filesystem:https://evil.example/x",
  "jar:https://evil.example/x!/",
];

/** URLs that must pass unchanged. */
export const SAFE_URLS = [
  "https://example.com/a?b=1&c=2",
  "http://example.com",
  "HTTPS://EXAMPLE.COM",
  "//cdn.example.com/x.js",
  "/admin/users?page=2",
  "users/1",
  "./javascript:alert(1)",
  "?q=javascript:alert(1)",
  "#javascript:alert(1)",
  "mailto:ada@example.com",
  "tel:+15555550100",
  "sms:+15555550100",
  "data:image/png;base64,iVBORw0KGgo=",
  "data:image/jpeg;base64,/9j/4AAQ",
  "",
];

/** Literal attribute text an author might write, combined with a value, that decodes to a script URL. */
export const ENTITY_OBFUSCATED_PREFIXES = [
  "&#106;avascript:",
  "&#106avascript:",
  "&#x6A;avascript:",
  "&#X6a;avascript:",
  "&#x0000006A;avascript:",
  "&#0000106;avascript:",
  "java&#x09;script:",
  "java&Tab;script:",
  "java&NewLine;script:",
  "javascript&colon;",
  "javascript&COLON;",
  "&#x20;javascript:",
];

/** Values for one CSS property that try to run code or break out of the declaration. */
export const UNSAFE_STYLE_VALUES = [
  "expression(alert(1))",
  "EXPRESSION(alert(1))",
  "expression (alert(1))",
  "exp/**/ression(alert(1))",
  "url(javascript:alert(1))",
  "url('javascript:alert(1)')",
  'url("javascript:alert(1)")',
  "url( javascript:alert(1) )",
  "URL(JAVASCRIPT:alert(1))",
  "url(vbscript:msgbox(1))",
  "url(data:text/html,<script>alert(1)</script>)",
  "u\\72l(javascript:alert(1))",
  "\\65xpression(alert(1))",
  "red; background: url(javascript:alert(1))",
  "red; position: fixed",
  "red} body { display: none",
  "red{",
  "</style><script>alert(1)</script>",
  "red</style>",
  "-moz-binding: url(http://evil.example/xss.xml#xss)",
  "url(http://evil.example/x.xml#xss); behavior: url(x.htc)",
  '"unbalanced',
  "'unbalanced",
  "calc((1px)",
  "calc(1px))",
  "red /* comment",
  "red\nposition: fixed",
  "@import url(http://evil.example/x.css)",
  "image-set('javascript:alert(1)' 1x)",
];

/** Property values that must pass unchanged. */
export const SAFE_STYLE_VALUES = [
  "50%",
  "1.5rem",
  "calc(100% - 2px)",
  "rgb(0 0 0 / 50%)",
  "var(--accent)",
  "url(/images/a.png)",
  "url('https://example.com/a.png')",
  '"Helvetica Neue", sans-serif',
  "#fff",
  "smooth",
];
