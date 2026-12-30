/**
 * Regression tests for the security review of decision 0200 and the fixes of decision 0201, one block per
 * finding or attack class checked: static files on Windows, redirects, the cross-site check, signatures,
 * cookies, Markdown, attributes, JSON in scripts and rate-limit keys.
 */
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addressKey, rateLimit } from "../../src/auth";
import { compileMarkdown } from "../../src/compiler/markdown";
import { redirect } from "../../src/index";
import { staticFiles } from "../../src/router/static";
import { attr, attrs, spread } from "../../src/server/attributes";
import { json } from "../../src/server/json";
import { hmacKeys, sign, verify } from "../../src/server/keys";
import { crossSiteCheck } from "../../src/server/origin";
import { BLOCKED_URL } from "../../src/server/url";
import { MAX_COOKIE_BYTES, open, seal } from "../../src/session/cookie";
import { aesKeys } from "../../src/server/keys";

const SECRET = "k".repeat(32);

describe("static files on Windows", () => {
  const dir = mkdtempSync(join(tmpdir(), "whippet-hardening-static-"));
  const root = join(dir, "public");
  mkdirSync(join(root, ".git"), { recursive: true });
  writeFileSync(join(root, ".env"), "SECRET");
  writeFileSync(join(root, ".git", "config"), "SECRET");
  writeFileSync(join(root, "ok.txt"), "ok");
  const serve = staticFiles(root);
  const get = (path: string) => serve(new Request(`http://localhost${path}`));

  test("an 8.3 short name cannot reach a hidden file", async () => {
    // On NTFS with short names enabled, `ENV~1` names `.env`; elsewhere the file simply does not exist.
    for (const path of ["/ENV~1", "/env~1", "/GIT~1/config", "/git~1/CONFIG"]) expect(await get(path)).toBeNull();
  });

  test("device names, streams and case variants", async () => {
    for (const path of ["/CON", "/nul", "/NUL.txt", "/COM1", "/LPT1", "/AUX", "/CONIN$", "/ok.txt::$DATA"]) {
      expect(await get(path)).toBeNull();
    }
    for (const path of ["/ok.txt:stream", "/ok.txt%3A%3A%24DATA", "/ok.txt%00.png", "/ok.txt.", "/ok.txt%20"]) {
      expect(await get(path)).toBeNull();
    }
    // A case variant of a public file is the same public file, which is fine to serve.
    const upper = await get("/OK.TXT");
    if (upper !== null) expect(await upper.text()).toBe("ok");
  });

  test("a public directory inside a hidden one still serves its files", async () => {
    // Only the part below the public directory is checked for hidden names, not the directory's own path.
    const hiddenParent = join(dir, ".cache", "public");
    mkdirSync(hiddenParent, { recursive: true });
    writeFileSync(join(hiddenParent, "ok.txt"), "ok");
    expect(await (await staticFiles(realpathSync(hiddenParent))(new Request("http://localhost/ok.txt")))?.text()).toBe(
      "ok",
    );
  });
});

describe("redirect() targets", () => {
  test("refuses open-redirect spellings", () => {
    for (const target of [
      "//evil.example",
      "/\\evil.example",
      "\\\\evil.example",
      "\\/evil.example",
      "/\t/evil.example",
      "/\n/evil.example",
      "\t//evil.example",
      " //evil.example",
      "https:\\\\evil.example",
      "https:/evil.example",
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      "data:text/html,x",
      "\u0000/x",
      "evil.example",
    ]) {
      expect(() => redirect(target)).toThrow(TypeError);
    }
  });

  test("encoded slashes stay a path on this host", () => {
    for (const target of ["/%2F/evil.example", "/%5C/evil.example", "/%2f%2fevil.example"]) {
      const location = redirect(target).location;
      expect(new URL(location, "https://app.example/").host).toBe("app.example");
    }
  });

  test("relative and absolute http(s) targets keep working", () => {
    for (const target of ["/login", "./next", "../up", "?page=2", "#top", "https://app.example/x"]) {
      expect(redirect(target).location).toBe(target);
    }
  });
});

describe("cross-site check edge cases", () => {
  const check = crossSiteCheck({ allowOrigins: ["https://admin.example.com"] });
  const post = (url: string, headers: Record<string, string>) => check(new Request(url, { method: "POST", headers }));

  test("Origin: null and malformed origins are refused", () => {
    for (const origin of ["null", "", "not a url", "https://", "file://"]) {
      expect(post("https://app.example/x", { origin })?.status).toBe(403);
    }
  });

  test("ports, IPv6 and IDN hosts compare exactly", () => {
    expect(post("http://localhost:3000/x", { origin: "http://localhost:3000" })).toBeUndefined();
    expect(post("http://localhost:3000/x", { origin: "http://localhost:3001" })?.status).toBe(403);
    expect(post("http://[::1]:3000/x", { origin: "http://[::1]:3000" })).toBeUndefined();
    expect(post("http://[::1]:3000/x", { origin: "http://[::2]:3000" })?.status).toBe(403);
    // Browsers send the ASCII (punycode) form; the URL parser normalises the request host the same way.
    expect(post("https://bücher.example/x", { origin: "https://xn--bcher-kva.example" })).toBeUndefined();
    expect(post("https://bücher.example/x", { origin: "https://xn--bcher-kva.example.evil" })?.status).toBe(403);
    expect(post("https://app.example/x", { origin: "https://app.example.evil.com" })?.status).toBe(403);
    expect(post("https://app.example/x", { origin: "https://evil.com#app.example" })?.status).toBe(403);
  });

  test("Sec-Fetch-Site wins over Origin and only exact values pass", () => {
    for (const site of ["cross-site", "same-site", "Same-Origin", "", "same-origin, cross-site"]) {
      expect(post("https://app.example/x", { origin: "https://app.example", "sec-fetch-site": site })?.status).toBe(
        403,
      );
    }
    // An allowed origin passes whatever Sec-Fetch-Site says.
    expect(post("https://app.example/x", { origin: "https://admin.example.com", "sec-fetch-site": "same-site" })).toBe(
      undefined,
    );
  });

  test("every non-safe method is checked, including unusual ones", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "PROPFIND"]) {
      const request = new Request("https://app.example/x", { method, headers: { "sec-fetch-site": "cross-site" } });
      expect(check(request)?.status).toBe(403);
    }
  });
});

describe("signature tags", () => {
  test("only the canonical spelling of a tag verifies", async () => {
    const keys = await hmacKeys(SECRET, "snapshot");
    const tag = await sign(keys, "data");
    expect(await verify(keys, "data", tag)).toBe(true);
    // The last character holds 4 data bits and 2 unused ones: its other 3 spellings decode to the same bytes.
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const last = alphabet.indexOf(tag.at(-1) ?? "A");
    let variants = 0;
    for (let bits = 0; bits < 4; bits++) {
      const char = alphabet[(last & 0b111100) | bits] ?? "A";
      const variant = tag.slice(0, -1) + char;
      if (variant === tag) continue;
      if (Buffer.from(variant, "base64url").equals(Buffer.from(tag, "base64url"))) variants += 1;
      expect(await verify(keys, "data", variant)).toBe(false);
    }
    expect(variants).toBe(3);
  });

  test("padding, standard base64 and wrong lengths fail without throwing", async () => {
    const keys = await hmacKeys(SECRET, "snapshot");
    const tag = await sign(keys, "data");
    for (const bad of [`${tag}=`, tag.replace(/-/g, "+").replace(/_/g, "/"), tag.slice(1), `${tag}A`, ""]) {
      if (bad !== tag) expect(await verify(keys, "data", bad)).toBe(false);
    }
  });
});

describe("session cookie size", () => {
  test("a value longer than any sealed cookie is refused before decoding", async () => {
    const keys = await aesKeys(SECRET, "session");
    const value = await seal(keys, "s", { id: "i", data: {}, expiresAt: 1 });
    expect(await open(keys, value)).not.toBeNull();
    expect(await open(keys, value + "A".repeat(MAX_COOKIE_BYTES))).toBeNull();
    expect(await open(keys, `v1.${"A".repeat(1_000_000)}`)).toBeNull();
  });
});

describe("Markdown", () => {
  const md = (source: string) => compileMarkdown(source, { filename: "page.md", id: "content/page" });

  test("an e-mail autolink with many dots renders in linear time", () => {
    const started = performance.now();
    const result = md(`a@${".".repeat(50_000)}x`);
    expect(performance.now() - started).toBeLessThan(2000);
    expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  });

  test("e-mail autolinks still get mailto:", () => {
    expect(md("Write to ada@example.com today.").code).toContain("mailto:ada@example.com");
  });

  test("frontmatter import keys are text, not regular expressions", () => {
    for (const key of ["(", "a(b+)+c", "[", "*", "\\"]) {
      const source = `---\nimports:\n  "${key.replace(/\\/g, "\\\\")}": ./x.whip\n---\n# Hi\n`;
      const result = md(source);
      expect(result.diagnostics.some((d) => d.code === "WHIP6002")).toBe(true);
    }
  });

  test("YAML alias bombs are reported, not expanded", () => {
    let yaml = "a0: &a0 [x,x,x,x,x,x,x,x,x,x]\n";
    for (let i = 1; i < 9; i++)
      yaml += `a${String(i)}: &a${String(i)} [${Array<string>(10)
        .fill(`*a${String(i - 1)}`)
        .join(",")}]\n`;
    const started = performance.now();
    const result = md(`---\n${yaml}---\n# Hi\n`);
    expect(performance.now() - started).toBeLessThan(5000);
    expect(result.diagnostics.some((d) => d.code === "WHIP6001")).toBe(true);
  });

  test("__proto__ in frontmatter stays data", () => {
    const result = md("---\n__proto__:\n  polluted: true\ntitle: T\n---\n# Hi\n");
    expect(result.frontmatter.title).toBe("T");
    expect(Object.getPrototypeOf(result.frontmatter)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe("SVG animation attributes", () => {
  test("to, from and values are URL-checked, as they can set href", () => {
    expect(attr("to", "javascript:alert(1)")).toBe(` to="${BLOCKED_URL}"`);
    expect(attr("from", " JaVaScRiPt:alert(1)")).toBe(` from="${BLOCKED_URL}"`);
    expect(attr("values", "https://a.example;javascript:alert(1)")).toBe(` values="${BLOCKED_URL}"`);
    expect(attrs([spread({ to: "javascript:x" })])).toBe(` to="${BLOCKED_URL}"`);
  });

  test("ordinary animation values pass", () => {
    expect(attr("to", "10")).toBe(` to="10"`);
    expect(attr("from", "0 0")).toBe(` from="0 0"`);
    expect(attr("values", "0;1;0")).toBe(` values="0;1;0"`);
    expect(attr("values", "1 0 0 0 0 0 1 0 0 0")).toBe(` values="1 0 0 0 0 0 1 0 0 0"`);
  });
});

describe("JSON in a script element", () => {
  test("cannot close the script, open a comment or break a line", () => {
    const out = json({ a: "</script><!--<script>", b: "\u2028\u2029", c: "&amp;" });
    expect(out).not.toMatch(/[<>&\u2028\u2029]/);
    expect(JSON.parse(out)).toEqual({ a: "</script><!--<script>", b: "\u2028\u2029", c: "&amp;" });
  });

  test("a value with quotes still needs attribute escaping", () => {
    // json() is for script elements; in an attribute it must go through attr(), which escapes the quotes.
    expect(attr("data-state", json({ a: 'x" onclick="y' }))).not.toContain('" onclick="');
  });
});

describe("rate-limit keys", () => {
  test("IPv6 addresses count by /64, IPv4 and mapped IPv4 by address", () => {
    expect(addressKey("203.0.113.7")).toBe("203.0.113.7");
    expect(addressKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(addressKey("2001:db8:1:2:aaaa::1")).toBe("2001:db8:1:2::/64");
    expect(addressKey("2001:db8:1:2:bbbb:cccc:dddd:eeee")).toBe("2001:db8:1:2::/64");
    expect(addressKey("2001:DB8:0001:0002::")).toBe("2001:db8:1:2::/64");
    expect(addressKey("::1")).toBe("0:0:0:0::/64");
    expect(addressKey("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
  });

  test("X-Forwarded-For cannot pick the default key", async () => {
    const hook = rateLimit({ window: 60, max: 1 });
    const server = { requestIP: () => ({ address: "2001:db8::1" }) };
    const call = (forwarded: string, address = "2001:db8::1") =>
      hook({
        request: new Request("http://localhost/login", { headers: { "x-forwarded-for": forwarded } }),
        server: { requestIP: () => ({ address }) },
      });
    expect(server.requestIP().address).toBe("2001:db8::1");
    expect(await call("1.1.1.1")).toBeUndefined();
    expect((await call("2.2.2.2"))?.status).toBe(429);
    // Another address in the same /64 shares the count.
    expect((await call("3.3.3.3", "2001:db8::ffff"))?.status).toBe(429);
  });
});
