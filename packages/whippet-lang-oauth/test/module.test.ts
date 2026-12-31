/**
 * The module form (decision 0439): `modules: [oauthModule({ ... })]` mounts the sign-in routes through
 * `createApp`, with the app's secret by default.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Context } from "whippet-lang";
import { createApp } from "whippet-lang/app";
import { oauthModule, oidc } from "../src/index";
import { CLIENT_ID, CLIENT_SECRET, fakeProvider, REDIRECT_BASE } from "./fake-provider";

const SECRET = "s".repeat(32);
// These tests read no Context field.
const emptyContext = (): Context => Object.create(null) as Context;
let fake: Awaited<ReturnType<typeof fakeProvider>>;
const root = mkdtempSync(join(tmpdir(), "whippet-oauth-module-"));

beforeAll(async () => {
  fake = await fakeProvider({});
});
afterAll(async () => {
  await fake.stop();
  rmSync(root, { recursive: true, force: true });
});

test("the module mounts the start and callback routes with the config's secret", async () => {
  const app = await createApp(
    {
      secret: SECRET,
      context: emptyContext,
      session: {},
      modules: [
        oauthModule({
          redirectBase: REDIRECT_BASE,
          providers: [oidc({ id: "fake", issuer: fake.issuer, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET })],
          onSignIn: () => "/",
        }),
      ],
    },
    { root },
  );
  const start = await app.handle(new Request(`${REDIRECT_BASE}/auth/fake`));
  expect(start.status).toBe(302);
  expect(start.headers.get("location")?.startsWith(fake.issuer)).toBe(true);
  expect((await app.handle(new Request(`${REDIRECT_BASE}/auth/nope`))).status).toBe(404);
});

test("a bad option stops startup with the module's name", async () => {
  const config = {
    secret: SECRET,
    context: emptyContext,
    modules: [oauthModule({ redirectBase: "ftp://x", providers: [], onSignIn: () => "/" })],
  };
  let message = "";
  try {
    await createApp(config, { root });
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  expect(message).toContain("whippet: modules: whippet-lang-oauth: setup failed:");
});
