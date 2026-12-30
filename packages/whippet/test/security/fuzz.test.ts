/**
 * Seeded fuzzing of the parsers that read attacker-controlled input (decision 0200): the session cookie decoder,
 * the signature verifier, the URL and style checks, attribute spreads, the static path resolver, the Markdown
 * renderer, the CSS scoper, and the live snapshot verifier, action lookup and bindings. Each must never throw on bad input and never accept what it should refuse. The
 * iteration counts keep the whole file well under a second or two.
 */
import { describe, expect, test } from "bun:test";
import { t } from "elysia";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scopeCss } from "../../src/compiler/style";
import { staticFiles } from "../../src/router/static";
import { attrs, spread } from "../../src/server/attributes";
import { isSafeStyle } from "../../src/server/css";
import { decodeForCheck } from "../../src/server/entities";
import { hmacKeys, aesKeys, sign, verify } from "../../src/server/keys";
import { styleElement } from "../../src/server/styles";
import { isSafeUrl } from "../../src/server/url";
import { open, seal } from "../../src/session/cookie";
import type { Session } from "../../src/index";
import { findAction } from "../../src/live/action";
import { applyBindings } from "../../src/live/bindings";
import { decodeSnapshot, encodeSnapshot, type Snapshot } from "../../src/live/snapshot";
import type { LiveAction, LiveDefinition } from "../../src/live/types";
import { compileMd } from "../markdown/load";
import { joinPicks, pick, random } from "./random";

const SECRET = "s".repeat(32);
const BASE64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const SAFE_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:", "sms:", "data:"]);

/** The protocol a browser would use for `url` on an https page, or null when it does not parse. */
function protocolOf(url: string): string | null {
  try {
    return new URL(url, "https://app.example/page").protocol;
  } catch {
    return null;
  }
}

/** One random edit: replace, insert or delete a character, truncate, or double the value. */
function mutate(next: () => number, value: string, alphabet: string): string {
  const at = Math.floor(next() * (value.length + 1));
  const char = alphabet[Math.floor(next() * alphabet.length)] ?? "A";
  switch (Math.floor(next() * 5)) {
    case 0:
      return value.slice(0, at) + char + value.slice(at + 1);
    case 1:
      return value.slice(0, at) + char + value.slice(at);
    case 2:
      return value.slice(0, at) + value.slice(at + 1);
    case 3:
      return value.slice(0, at);
    default:
      return value + value;
  }
}

describe("session cookie decoder", () => {
  test("a changed cookie never opens, unless it decodes to the same bytes", async () => {
    const keys = await aesKeys(SECRET, "session");
    // Tests store arbitrary JSON objects; the application's Session interface is empty in this program.
    const data = { userId: 1, role: "admin" } as Session;
    const value = await seal(keys, "s", { id: "id", data, expiresAt: 1 });
    const bytes = Buffer.from(value.slice(3), "base64url");
    const next = random(0xc00c1e);
    const alphabet = `${BASE64URL}.=%;"{} \u0000\u00ff`;
    for (let i = 0; i < 400; i++) {
      let candidate = value;
      const edits = 1 + Math.floor(next() * 3);
      for (let e = 0; e < edits; e++) candidate = mutate(next, candidate, alphabet);
      const opened = await open(keys, candidate);
      if (opened !== null) {
        // GCM authenticates the bytes, so only another spelling of the same bytes may open.
        expect(candidate.startsWith("v1.")).toBe(true);
        expect(Buffer.from(candidate.slice(3), "base64url").equals(bytes)).toBe(true);
      }
    }
  });

  test("random values never throw and never open", async () => {
    const keys = await aesKeys(SECRET, "session");
    const next = random(7);
    const pieces = ["v1.", "v2.", "A", "_", "-", "=", "%", ".", "AAAAAAAAAAAAAAAA", "\u00e9", "{}", "null"];
    for (let i = 0; i < 400; i++) {
      expect(await open(keys, joinPicks(next, pieces, 40))).toBeNull();
    }
  });
});

describe("signature verifier", () => {
  test("only the exact tag verifies", async () => {
    const keys = await hmacKeys(SECRET, "snapshot");
    const message = '{"state":{"count":1}}';
    const tag = await sign(keys, message);
    const next = random(0x5157);
    for (let i = 0; i < 400; i++) {
      const candidate = mutate(next, tag, `${BASE64URL}=+/`);
      expect(await verify(keys, message, candidate)).toBe(candidate === tag);
    }
  });

  test("a changed message never verifies", async () => {
    const keys = await hmacKeys(SECRET, "snapshot");
    const message = '{"state":{"count":1}}';
    const tag = await sign(keys, message);
    const next = random(0x3e55a6e);
    for (let i = 0; i < 300; i++) {
      const candidate = mutate(next, message, '{}":,0123456789abc\u0000');
      if (candidate !== message) expect(await verify(keys, candidate, tag)).toBe(false);
    }
  });
});

describe("URL checker", () => {
  const PIECES = [
    "java",
    "script",
    "JaVa",
    "vbscript",
    "data",
    "blob",
    "file",
    "http",
    "s",
    ":",
    "&colon;",
    "&#58;",
    "&#x3a;",
    "%3a",
    "\t",
    "\n",
    "\r",
    "\u0000",
    "\u0001",
    "\u001f",
    " ",
    "\u00a0",
    "\u200b",
    "\ufeff",
    "\u2028",
    "\u000b",
    "/",
    "\\",
    "//",
    "?",
    "#",
    "image/png;base64,",
    "image/svg+xml;base64,",
    "text/html,",
    "alert(1)",
    "x",
  ];

  test("whatever the checker accepts, a browser opens with a safe scheme", () => {
    const next = random(0x0e1);
    for (let i = 0; i < 20_000; i++) {
      const url = joinPicks(next, PIECES, 8);
      // Literal template text reaches the checks decoded; dynamic values are checked as they are.
      for (const seen of [url, decodeForCheck(url)]) {
        if (!isSafeUrl(seen)) continue;
        const protocol = protocolOf(seen);
        if (protocol !== null && !SAFE_PROTOCOLS.has(protocol)) throw new Error(`accepted ${JSON.stringify(seen)}`);
        if (protocol === "data:") expect(seen.replace(/\s/g, "")).toMatch(/^data:image\/(?!svg)/i);
      }
    }
  });
});

/** The targets of `url()` functions as CSS reads them: a `url(` inside a quoted string is just text. */
function cssUrls(value: string): string[] {
  const urls: string[] = [];
  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    if (char === '"' || char === "'") {
      const end = value.indexOf(char, i + 1);
      i = end === -1 ? value.length : end;
    } else if (value.slice(i, i + 4).toLowerCase() === "url(") {
      const rest = value.slice(i + 4).trimStart();
      const quote = rest.startsWith('"') ? '"' : rest.startsWith("'") ? "'" : null;
      const end = quote === null ? rest.indexOf(")") : rest.indexOf(quote, 1);
      urls.push((quote === null ? rest.slice(0, end === -1 ? undefined : end) : rest.slice(1, end)).trim());
      i += 3;
    }
  }
  return urls;
}

describe("style checker", () => {
  const PIECES = [
    "color: red",
    ";",
    " ",
    "url(",
    ")",
    "(",
    '"',
    "'",
    "javascript:",
    "java\tscript:",
    "expression(",
    "-moz-binding",
    "behavior:",
    "@import",
    "/*",
    "*/",
    "\\",
    "{",
    "}",
    "<",
    "</style>",
    "https://x/y.png",
    "data:image/png;base64,AA==",
    "data:image/svg+xml,<svg>",
    "calc(1px + 2px)",
    "\u0000",
    "\n",
  ];

  test("accepted values cannot leave their declaration or load an unsafe URL", () => {
    const next = random(0x57c1e);
    for (let i = 0; i < 10_000; i++) {
      const value = joinPicks(next, PIECES, 8);
      if (!isSafeStyle(value)) continue;
      expect(value).not.toMatch(/[{}<>\\]|\/\*|\*\//);
      expect(value.toLowerCase().replace(/\s/g, "")).not.toMatch(/javascript:|expression\(|-moz-binding|@import/);
      for (const url of cssUrls(value)) {
        const protocol = protocolOf(url);
        if (protocol !== null && !SAFE_PROTOCOLS.has(protocol)) throw new Error(`accepted ${JSON.stringify(value)}`);
      }
    }
  });
});

describe("attribute spreads", () => {
  const NAMES = [
    "title",
    "href",
    "HREF",
    "onclick",
    "OnLoad",
    "srcdoc",
    "style",
    "class",
    "data-x",
    "a b",
    'x"',
    "x>",
    "__proto__",
    "constructor",
    "aria-hidden",
    "formaction",
    "xlink:href",
    "to",
    "values",
  ];
  const VALUES: readonly unknown[] = [
    "plain",
    '"><script>alert(1)</script>',
    "javascript:alert(1)",
    " java\tscript:x",
    "color: red",
    "x: url(javascript:y)",
    "0;javascript:alert(1)",
    true,
    false,
    null,
    undefined,
    0,
  ];
  // Output is only ever ` name` or ` name="..."` with no quote, `<` or `>` inside the value.
  const WELL_FORMED = /^(?: [^\s"'<>/=]+(?:="[^"<>]*")?)*$/;

  test("output is well-formed, has no handlers, and URLs are safe or blocked", () => {
    const next = random(0xa77);
    for (let i = 0; i < 3000; i++) {
      const object: Record<string, unknown> = {};
      const count = 1 + Math.floor(next() * 4);
      for (let k = 0; k < count; k++) object[pick(next, NAMES)] = pick(next, VALUES);
      let out: string;
      try {
        out = attrs([spread(object)]);
      } catch (error) {
        // Invalid names and handlers are refused loudly, which is the safe outcome.
        expect(error).toBeInstanceOf(TypeError);
        continue;
      }
      expect(out).toMatch(WELL_FORMED);
      expect(out).not.toMatch(/ on\w*=| srcdoc=/i);
      for (const match of out.matchAll(/ (href|formaction|xlink:href|to)="([^"]*)"/gi)) {
        const protocol = protocolOf(decodeForCheck(match[2] ?? ""));
        if (protocol !== null) expect(SAFE_PROTOCOLS.has(protocol) || protocol === "about:").toBe(true);
      }
    }
  });
});

describe("static path resolver", () => {
  const dir = mkdtempSync(join(tmpdir(), "whippet-fuzz-static-"));
  const root = join(dir, "public");
  mkdirSync(join(root, "sub"), { recursive: true });
  mkdirSync(join(root, ".git"));
  writeFileSync(join(root, "ok.txt"), "public-ok");
  writeFileSync(join(root, "sub", "inner.txt"), "public-inner");
  writeFileSync(join(root, ".env"), "SECRET-ENV");
  writeFileSync(join(root, ".git", "config"), "SECRET-GIT");
  writeFileSync(join(dir, "secret.txt"), "SECRET-OUTSIDE");
  const serve = staticFiles(root);

  const PIECES = [
    "/",
    "/",
    "ok.txt",
    "sub",
    "inner.txt",
    "..",
    ".",
    "%2e",
    "%2E%2e",
    "%2f",
    "%5c",
    "\\",
    ".env",
    "ENV~1",
    "GIT~1",
    ".git",
    "config",
    "secret.txt",
    "CON",
    "nul",
    "COM1",
    "::$DATA",
    ":stream",
    "%00",
    "%",
    "%c0%af",
    "OK.TXT",
    " ",
    "%20",
    "C:",
    "~",
  ];

  test("only the public files are ever served", async () => {
    const next = random(0x5747);
    for (let i = 0; i < 1500; i++) {
      const path = `/${joinPicks(next, PIECES, 6)}`;
      const request = new Request("http://localhost/");
      // A proxy keeps the raw target: `new Request` would normalise `..` before the handler sees it.
      const raw = new Proxy(request, {
        get: (object, key): unknown => (key === "url" ? `http://localhost${path}` : Reflect.get(object, key)),
      });
      const response = await serve(raw);
      if (response !== null) expect(["public-ok", "public-inner"]).toContain(await response.text());
    }
  });
});

describe("Markdown renderer", () => {
  const PIECES = [
    "[a](javascript:alert(1))",
    "[a](JaVaScRiPt&colon;alert(1))",
    "[a](java&#x09;script:x)",
    "[a](<java script:x>)",
    "[a](%6Aavascript:x)",
    "![i](data:image/svg+xml;base64,PHN2Zz4=)",
    "![i](data:image/png;base64,AAAA)",
    "[r]: vbscript:x",
    "[r]",
    "<javascript:alert(1)>",
    "<mailto:a@b.c>",
    "www.example.com",
    "a@b.c",
    "https://example.com/?q=<script>",
    '[t](https://x "a\\" onmouseover=alert(1) x=\\"")',
    "<img src=x onerror=alert(1)>",
    "<a href=javascript:x>y</a>",
    "`<script>`",
    "**",
    " ",
    "\n",
    "\n\n",
  ];

  test("no unsafe link, image, tag or handler reaches the page", () => {
    const next = random(0x3d);
    for (let i = 0; i < 600; i++) {
      const source = joinPicks(next, PIECES, 10);
      const result = compileMd(source);
      if (result.code === "") continue;
      const body = result.code.slice(result.code.indexOf("async render("));
      // Static HTML sits in JSON string literals appended to `$o`.
      const html = [...body.matchAll(/\$o \+= ("(?:[^"\\]|\\.)*");/g)]
        .map((match) => JSON.parse(match[1] ?? '""') as string)
        .join("");
      for (const [, name = "", attributes = ""] of html.matchAll(/<([a-z][a-z0-9]*)([^>]*)>/gi)) {
        expect(["script", "iframe", "object", "embed", "svg", "math", "style", "form"]).not.toContain(
          name.toLowerCase(),
        );
        // Text inside a quoted value is only text; the attribute names are what matter.
        expect(attributes.replace(/"[^"]*"/g, '""')).not.toMatch(/\son\w*=|\sstyle=|\ssrcdoc=/i);
      }
      for (const match of html.matchAll(/ (?:href|src)="([^"]*)"/g)) {
        const url = decodeForCheck(match[1] ?? "");
        const protocol = protocolOf(url);
        if (protocol !== null) expect(SAFE_PROTOCOLS.has(protocol) || protocol === "about:").toBe(true);
        if (protocol === "data:") expect(url).toMatch(/^data:image\/(?!svg)/i);
      }
    }
  });
});

describe("CSS scoper", () => {
  const PIECES = [
    ".a",
    "b",
    " ",
    ",",
    "{",
    "}",
    "color: red;",
    ":global(.x)",
    ":is(.a, .b)",
    "@media (min-width: 1px)",
    "@keyframes spin",
    "@import 'x.css';",
    "animation: spin 1s;",
    "/*",
    "*/",
    '"',
    "'",
    "\\",
    "</style><script>alert(1)</script>",
    "content: '</style>';",
    "&",
    ">",
    '[x="}"]',
    "\n",
  ];

  test("never throws, and the scoped CSS cannot close its style element", () => {
    const next = random(0xc55);
    for (let i = 0; i < 3000; i++) {
      const css = joinPicks(next, PIECES, 12);
      for (const attribute of ["data-w-abc123", null]) {
        const { css: scoped } = scopeCss(css, attribute);
        const element = styleElement(scoped);
        if (element !== "") expect(element.match(/<\/style/gi)?.length).toBe(1);
      }
    }
  });
});

describe("live snapshot verifier", () => {
  const snapshot: Snapshot = { c: "views/Todos", i: "id", b: "build", p: {}, s: { n: 1 }, u: "guest", t: 1, x: 2 };

  test("a changed token never decodes", async () => {
    const keys = await hmacKeys(SECRET, "snapshot");
    const token = await encodeSnapshot(keys, snapshot);
    const next = random(0x5a95);
    for (let i = 0; i < 500; i++) {
      let candidate = token;
      const edits = 1 + Math.floor(next() * 3);
      for (let e = 0; e < edits; e++) candidate = mutate(next, candidate, `${BASE64URL}.=+/ `);
      const decoded = await decodeSnapshot(keys, candidate);
      if (candidate === token) expect(decoded).toEqual(snapshot);
      else expect(decoded).toBeNull();
    }
  });

  test("tokens signed for another purpose or with another key are refused", async () => {
    const token = await encodeSnapshot(await hmacKeys(SECRET, "snapshot"), snapshot);
    expect(await decodeSnapshot(await hmacKeys(SECRET, "csrf"), token)).toBeNull();
    expect(await decodeSnapshot(await hmacKeys("t".repeat(32), "snapshot"), token)).toBeNull();
    for (const value of [null, 1, {}, [], "", ".", "a.", ".b", "a.b.c"]) {
      expect(await decodeSnapshot(await hmacKeys(SECRET, "snapshot"), value)).toBeNull();
    }
  });
});

describe("live action names and bindings", () => {
  // A minimal definition: one action and one bindable state value; nothing here is ever run.
  const run = (): Promise<unknown> => Promise.resolve(null);
  const actions = Object.assign(Object.create(null) as Record<string, LiveAction>, { add: { params: [], run } });
  const definition = {
    state: { q: t.String(), user: t.Object({ name: t.String() }), secret: null },
    bindings: ["q", "user.name"],
    actions,
  } as unknown as LiveDefinition; // Only `state`, `bindings` and `actions` are read by findAction and applyBindings.

  const NAMES = [
    "add",
    "constructor",
    "__proto__",
    "toString",
    "hasOwnProperty",
    "prototype",
    "valueOf",
    "q",
    "user",
    "user.name",
    "user.__proto__",
    "user.constructor",
    "secret",
    "q.length",
    "",
    ".",
    "add ",
    "ADD",
    "__defineGetter__",
  ];

  test("only the declared action is ever found", () => {
    for (const name of NAMES) expect(findAction(definition, name) !== undefined).toBe(name === "add");
  });

  test("bindings never reach prototypes or unbound state", () => {
    const next = random(0xb1d);
    const VALUES: readonly unknown[] = [
      "x",
      1,
      null,
      { polluted: true },
      { name: "n" },
      [],
      JSON.parse('{"__proto__":{"polluted":true}}'),
    ];
    for (let i = 0; i < 2000; i++) {
      const bindings: Record<string, unknown> = {};
      const count = 1 + Math.floor(next() * 3);
      for (let k = 0; k < count; k++) {
        Object.defineProperty(bindings, pick(next, NAMES), {
          value: pick(next, VALUES),
          enumerable: true,
          configurable: true,
          writable: true,
        });
      }
      const result = applyBindings(definition, { q: "", user: { name: "a" }, secret: "s" }, bindings);
      if (result.ok) {
        expect(result.state.secret).toBe("s");
        expect(Object.getPrototypeOf(result.state)).toBe(Object.prototype);
      }
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    }
  });
});
