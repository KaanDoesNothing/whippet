/**
 * The magazine in memory, as `whippet dev` builds it: pages in both languages with their head tags, images that
 * reserve their space, error pages, the sitemap and feeds, and both forms without JavaScript, including the
 * newsletter's double opt-in through the job queue and the dev mailer.
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { mailer } from "whippet-lang/email";
import { createTestApp, runJobs, type TestApp } from "whippet-lang/test";
import { DESK } from "../app/jobs/contact-message";
import { subscriber } from "../app/newsletter";

const root = join(import.meta.dir, "..");
let app: TestApp;

beforeAll(async () => {
  app = await createTestApp({ root });
});

/** A form post from a page of the site, as a browser without JavaScript sends it. */
function post(path: string, from: string, fields: Record<string, string>): Promise<Response> {
  return app.fetch(path, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", referer: `http://localhost${from}` },
    body: new URLSearchParams(fields).toString(),
    redirect: "manual",
  });
}

describe("pages", () => {
  test("an article in French: language, title, canonical, alternates, Open Graph", async () => {
    const page = await app.page("/fr/articles/kiln");
    expect(page.attr("html", "lang")).toBe("fr");
    expect(page.text("title")).toBe("Trois jours à cuire un four à bois · La Revue de Fernwick");
    expect(page.attr('link[rel="canonical"]', "href")).toBe("https://magazine.example.com/fr/articles/kiln");
    const alternates = page.find('link[rel="alternate"][hreflang]').map((link) => link.attributes.hreflang);
    expect(alternates).toEqual(["en", "fr", "x-default"]);
    expect(page.attr('meta[property="og:image"]', "content")).toMatch(
      /^https:\/\/magazine\.example\.com\/_whippet\/og\/\w+\.png$/,
    );
    // An article, in the Open Graph locale format (decision 0924).
    expect(page.attr('meta[property="og:type"]', "content")).toBe("article");
    expect(page.attr('meta[property="og:locale"]', "content")).toBe("fr_FR");
    expect(page.attr('meta[property="article:published_time"]', "content")).toBe("2026-10-12T00:00:00.000Z");
    expect(page.attr('meta[property="article:author"]', "content")).toBe("Ines Vautrin");
    expect(page.find('meta[property="article:tag"]').map((tag) => tag.attributes.content)).toEqual(["artisanat"]);
    expect((await app.page("/about")).attr('meta[property="og:type"]', "content")).toBe("website");
    expect(page.attr('link[type="application/rss+xml"]', "href")).toBe("/fr/feed.xml");
    expect(page.text("time")).toBe("12 octobre 2026");
    // The switcher keeps the story: same slug in every language.
    expect(page.attr('a[hreflang="en"]', "href")).toBe("/articles/kiln");
    expect(page.find(".cards li").length).toBeGreaterThan(0);
  });

  test("every image has its size, alt text and a srcset; only the first is eager", async () => {
    for (const path of ["/", "/fr/page/2", "/articles/loom", "/tags/craft", "/authors/noor-achterberg"]) {
      const page = await app.page(path);
      const images = page.find("img");
      expect(images.length).toBeGreaterThan(0);
      for (const image of images) {
        expect(image.attributes.width).toBe("1600");
        expect(image.attributes.height).toBe("900");
        expect(image.attributes.alt?.length ?? 0).toBeGreaterThan(10);
        expect(image.attributes.srcset).toContain("640w");
        expect(image.attributes.sizes).toBeDefined();
      }
      const eager = images.filter((image) => image.attributes.loading === "eager");
      expect(eager.length).toBeLessThanOrEqual(1);
    }
  });

  test("pagination: newer and older links, no page 1 twice, nothing past the end", async () => {
    const two = await app.page("/page/2");
    expect(two.attr('a[rel="prev"]', "href")).toBe("/");
    expect(two.attr('a[rel="next"]', "href")).toBe("/page/3");
    expect((await app.fetch("/page/1")).status).toBe(404);
    expect((await app.fetch("/page/4")).status).toBe(404);
    expect((await app.fetch("/fr/page/x")).status).toBe(404);
  });

  test("the About page is about.md, translated by about.fr.md (decision 0922)", async () => {
    const english = await app.page("/about");
    expect(english.text("h1")).toBe("About the Fernwick Review");
    expect(english.find(".prose h2").length).toBeGreaterThan(0);
    const french = await app.page("/fr/about");
    expect(french.text("h1")).toBe("À propos de la Revue de Fernwick");
    expect(french.attr('meta[name="description"]', "content")).toBe(
      "Un magazine inventé sur une ville inventée, fait pour tester Whippet.",
    );
    expect(french.attr('a[hreflang="en"]', "href")).toBe("/about");
  });

  test("a story in English only: no French listing, link or hreflang, and a 404 at its French address", async () => {
    const story = await app.page("/articles/tide-tables");
    const alternates = story.find('link[rel="alternate"][hreflang]').map((link) => link.attributes.hreflang);
    expect(alternates).toEqual(["en", "x-default"]);
    // The switcher sends French readers to the French home page, not to a missing story.
    expect(story.attr('a[hreflang="fr"]', "href")).toBe("/fr");
    expect((await app.fetch("/fr/articles/tide-tables")).status).toBe(404);
    expect(await (await app.fetch("/fr/page/3")).text()).not.toContain("tide-tables");
  });

  test("not found and server errors have their own pages, in the visitor's language", async () => {
    const missing = await app.fetch("/fr/nulle-part");
    expect(missing.status).toBe(404);
    expect(await missing.text()).toContain("Page introuvable");
    expect((await app.fetch("/tags/unknown")).status).toBe(404);
    const failed = await app.fetch("/oops");
    expect(failed.status).toBe(500);
    expect(await failed.text()).toContain("Something went wrong");
  });

  test("sitemap lists both languages with alternates, and leaves out the broken page", async () => {
    const sitemap = await (await app.fetch("/sitemap.xml")).text();
    expect(sitemap).toContain("<loc>https://magazine.example.com/fr/articles/kiln</loc>");
    expect(sitemap).toContain('hreflang="fr"');
    expect(sitemap).not.toContain("/oops");
  });

  test("an article's preview image is a 1200 × 630 PNG", async () => {
    const page = await app.page("/fr/articles/kiln");
    const image = new URL(page.attr('meta[property="og:image"]', "content") ?? "").pathname;
    const response = await app.fetch(image);
    expect(response.headers.get("content-type")).toBe("image/png");
    const bytes = await response.bytes();
    expect(await new Bun.Image(bytes).metadata()).toMatchObject({ width: 1200, height: 630 });
    if (Bun.env.MAGAZINE_OG_OUT !== undefined) await Bun.write(Bun.env.MAGAZINE_OG_OUT, bytes);
  });

  test("feeds and the search index answer with their types", async () => {
    const feed = await app.fetch("/fr/feed.xml");
    expect(feed.headers.get("content-type")).toBe("application/rss+xml; charset=utf-8");
    expect((await app.fetch("/atom.xml")).headers.get("content-type")).toBe("application/atom+xml; charset=utf-8");
    const index: unknown = await (await app.fetch("/search.json")).json();
    expect(Array.isArray(index) ? index.length : 0).toBe(11);
  });
});

describe("contact form without JavaScript", () => {
  test("a refused post comes back with messages in French and keeps what was typed", async () => {
    const refused = await post("/api/contact", "/fr/contact", { name: "", email: "nope", message: "Salut" });
    expect(refused.status).toBe(303);
    expect(refused.headers.get("location")).toBe("/fr/contact");
    const page = await app.page("/fr/contact");
    expect(page.text("#field-name-error")).toBe("Ce champ est obligatoire.");
    expect(page.text("#field-email-error")).toBe("Saisissez une adresse e-mail.");
    expect(page.attr("#field-email", "value")).toBe("nope");
    expect(page.attr("#field-email", "aria-invalid")).toBe("true");
    expect(page.text("#field-message")).toBe("Salut");
  });

  test("an accepted post queues the email to the editors and redirects", async () => {
    const accepted = await post("/api/contact", "/contact", {
      name: "Wren Halloway",
      email: "wren@example.com",
      message: "A correction about the bridges.",
    });
    expect(accepted.headers.get("location")).toBe("/contact?sent=1");
    expect((await app.page("/contact?sent=1")).text('[role="status"]')).toContain("Thank you");
    await runJobs();
    const message = mailer().outbox?.last(DESK)?.message;
    expect(message?.subject).toBe("A message from Wren Halloway");
    expect(message?.replyTo).toMatchObject({ address: "wren@example.com" });
  });
});

describe("newsletter double opt-in", () => {
  test("signing up sends a link; only the link confirms; it works once", async () => {
    const sent = await post("/api/newsletter", "/fr/newsletter", { email: "Pim@example.com" });
    expect(sent.headers.get("location")).toBe("/fr/newsletter?sent=1");
    expect((await subscriber("pim@example.com"))?.status).toBe("pending");
    await runJobs();
    const message = mailer().outbox?.last("Pim@example.com")?.message;
    expect(message?.subject).toBe("Confirmez votre abonnement à la Revue de Fernwick");
    const link = /href="([^"]+)"/.exec(message?.html ?? "")?.[1]?.replaceAll("&amp;", "&");
    expect(link).toMatch(/^https:\/\/magazine\.example\.com\/fr\/newsletter\/confirm\?token=[\w-]+$/);
    const path = new URL(link ?? "").pathname + new URL(link ?? "").search;
    expect((await app.page(path)).text('[role="status"]')).toContain("Vous êtes abonné");
    expect((await subscriber("pim@example.com"))?.status).toBe("confirmed");
    // A second visit, or a made-up token, says the link is not valid.
    expect((await app.page(path)).text('[role="alert"]')).toContain("n'est plus valable");
    expect((await app.page("/newsletter/confirm?token=made-up-token-of-some-length")).has('[role="alert"]')).toBe(true);
  });

  test("a refused address comes back with a message; a confirmed one gets no second email", async () => {
    await post("/api/newsletter", "/newsletter", { email: "not an address" });
    expect((await app.page("/newsletter")).text("#field-email-error")).toBe("Enter an email address.");
    const before = mailer().outbox?.messages.length ?? 0;
    await post("/api/newsletter", "/newsletter", { email: "pim@example.com" });
    await runJobs();
    expect(mailer().outbox?.messages.length ?? 0).toBe(before);
  });
});
