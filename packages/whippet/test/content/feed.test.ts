/**
 * `feed()` (decision 0921): RSS 2.0 and Atom with escaping, absolute links from `site.url`, the dates of each
 * format, and the elements each specification requires.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { configureSite } from "../../src/router/site-url";
import { FEED_TYPES, feed, type FeedItem } from "../../src/content";

const ITEMS: FeedItem[] = [
  {
    title: "Tides & <tables>",
    link: "/notes/tides",
    date: new Date("2027-01-02T08:30:00Z"),
    summary: 'A "quoted" summary\u0007 with a bell.',
    author: "Ada",
    categories: ["sea", "maths"],
    content: '<p>Body with <a href="/x">a link</a> and ]]> inside.</p>',
  },
  { title: "Old", link: "https://elsewhere.example/old", date: new Date("2026-12-01T00:00:00Z"), id: "urn:old" },
];

beforeEach(() => {
  configureSite({ url: "https://notes.example.com/blog", production: true });
});
afterEach(() => {
  configureSite(null);
});

describe("feed: RSS 2.0", () => {
  test("writes the channel and items with escaped text, absolute links and RFC 822 dates", async () => {
    const xml = await feed(ITEMS, {
      format: "rss",
      title: "Notes",
      path: "/feed.xml",
      language: "en",
    });
    expect(xml).toStartWith('<?xml version="1.0" encoding="utf-8"?>\n<rss version="2.0" ');
    expect(xml).toContain("<title>Notes</title>");
    expect(xml).toContain("<link>https://notes.example.com/blog/</link>");
    // A channel must have a description; it defaults to the title.
    expect(xml).toContain("<description>Notes</description>");
    expect(xml).toContain("<language>en</language>");
    expect(xml).toContain(
      '<atom:link href="https://notes.example.com/blog/feed.xml" rel="self" type="application/rss+xml"/>',
    );
    expect(xml).toContain("<lastBuildDate>Sat, 02 Jan 2027 08:30:00 GMT</lastBuildDate>");
    expect(xml).toContain("<title>Tides &amp; &lt;tables&gt;</title>");
    expect(xml).toContain("<link>https://notes.example.com/blog/notes/tides</link>");
    expect(xml).toContain('<guid isPermaLink="true">https://notes.example.com/blog/notes/tides</guid>');
    expect(xml).toContain("<pubDate>Sat, 02 Jan 2027 08:30:00 GMT</pubDate>");
    expect(xml).toContain("<dc:creator>Ada</dc:creator>");
    // Quotes escaped, and the control character, which XML cannot hold even escaped, dropped.
    expect(xml).toContain("<description>A &quot;quoted&quot; summary with a bell.</description>");
    expect(xml).toContain("<category>sea</category>\n      <category>maths</category>");
    expect(xml).toContain(
      '<content:encoded><![CDATA[<p>Body with <a href="/x">a link</a> and ]]]]><![CDATA[> inside.</p>]]></content:encoded>',
    );
    // An absolute link passes through; an id that is not the link is not a permalink.
    expect(xml).toContain("<link>https://elsewhere.example/old</link>");
    expect(xml).toContain('<guid isPermaLink="false">urn:old</guid>');
    expect(xml.match(/<item>/g)?.length).toBe(2);
    expect(xml).toEndWith("</channel>\n</rss>\n");
  });

  test("maps any list with `item`, which may be async, and keeps `limit` items", async () => {
    const posts = [
      { slug: "a", data: { title: "A", date: new Date("2027-01-03") } },
      { slug: "b", data: { title: "B", date: new Date("2027-01-02") } },
    ];
    const xml = await feed(posts, {
      format: "rss",
      title: "Notes",
      description: "Short notes",
      path: "/feed.xml",
      limit: 1,
      item: (post) => Promise.resolve({ title: post.data.title, link: `/n/${post.slug}`, date: post.data.date }),
    });
    expect(xml).toContain("<description>Short notes</description>");
    expect(xml).toContain("<title>A</title>");
    expect(xml).not.toContain("<title>B</title>");
  });
});

describe("feed: Atom", () => {
  test("writes id, updated, self link and an author for every entry, with RFC 3339 dates", async () => {
    const xml = await feed(ITEMS, {
      format: "atom",
      title: "Notes",
      description: "Short notes",
      path: "/fr/atom.xml",
      link: "/fr/",
      language: "fr",
    });
    expect(xml).toContain('<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="fr">');
    expect(xml).toContain("<subtitle>Short notes</subtitle>");
    expect(xml).toContain("<id>https://notes.example.com/blog/fr/</id>");
    expect(xml).toContain(
      '<link rel="self" type="application/atom+xml" href="https://notes.example.com/blog/fr/atom.xml"/>',
    );
    expect(xml).toContain("<updated>2027-01-02T08:30:00.000Z</updated>");
    expect(xml).toContain('<link rel="alternate" href="https://notes.example.com/blog/notes/tides"/>');
    expect(xml).toContain("<published>2027-01-02T08:30:00.000Z</published>");
    expect(xml).toContain("<author><name>Ada</name></author>");
    // Atom needs an author per entry: without one, the feed's title stands in.
    expect(xml).toContain("<author><name>Notes</name></author>");
    expect(xml).toContain("<id>urn:old</id>");
    expect(xml).toContain('<category term="sea"/>');
    expect(xml).toContain(
      '<content type="html" xml:base="https://notes.example.com/blog/notes/tides">&lt;p&gt;Body with &lt;a href=&quot;/x&quot;&gt;',
    );
    expect(xml).toEndWith("</feed>\n");
  });

  test("an empty feed is still valid", async () => {
    const xml = await feed([], { format: "atom", title: "Notes", path: "/atom.xml", author: "Ada" });
    expect(xml).toContain("<updated>1970-01-01T00:00:00.000Z</updated>");
    expect(xml).toContain("<author><name>Ada</name></author>");
    expect(xml).not.toContain("<entry>");
  });
});

describe("feed: mistakes", () => {
  test("an item without a valid date names the item", async () => {
    const broken = { title: "No date", link: "/x", date: new Date("not a date") };
    await expect(feed([broken], { format: "rss", title: "T", path: "/feed.xml" })).rejects.toThrow(
      "feed: item 1 (No date): date is not a valid Date.",
    );
  });

  test("an unknown format is refused", async () => {
    const options = JSON.parse('{"format":"json","title":"T","path":"/feed.json"}') as Parameters<typeof feed>[1];
    await expect(feed([], options)).rejects.toThrow('feed: format must be "rss" or "atom", not "json".');
  });

  test("the content types", () => {
    expect(FEED_TYPES).toEqual({
      rss: "application/rss+xml; charset=utf-8",
      atom: "application/atom+xml; charset=utf-8",
    });
  });
});
