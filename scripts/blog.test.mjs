// @vitest-environment node
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { askBox, build, HOME_IMAGES, parsePost, postImages, postPage, readPosts, readingMinutes, relatedTo, renderPost, sitemap, slugify } from "./blog.mjs";

const post = (name, date, tags, extra = "") => `---
title: ${name}
description: About ${name}.
date: ${date}
tags: ${tags}
---

## First part
Some words. See [the other post](/blog/b/) or [a site](https://example.com).
${extra}`;

describe("blog", () => {
  it("reads a post's header", () => {
    const p = parsePost(post("Reorder points: a guide", "2026-11-17", "Reordering, Small shops"), "reorder-points.md");
    expect(p).toMatchObject({ slug: "reorder-points", title: "Reorder points: a guide", date: "2026-11-17", updated: "2026-11-17", tags: ["Reordering", "Small shops"] });
    expect(() => parsePost("no header", "x.md")).toThrow(/must start/);
    expect(() => parsePost("---\ntitle: X\ndate: 2026-11-17\n---\n", "x.md")).toThrow(/description/);
  });

  it("gives headings ids for the contents list, and opens outside links in a new tab", () => {
    const { html, toc } = renderPost("## Count by area, not all at once\ntext [in](/blog/x/) [out](https://example.com)");
    expect(toc).toEqual([{ id: "count-by-area-not-all-at-once", text: "Count by area, not all at once" }]);
    expect(html).toContain('<h2 id="count-by-area-not-all-at-once">');
    const apostrophe = renderPost("## A bakery's flour");
    expect(apostrophe.toc).toEqual([{ id: "a-bakerys-flour", text: "A bakery&#39;s flour" }]); // shown once-escaped, as an apostrophe
    expect(html).toContain('<a href="/blog/x/">in</a>');
    expect(html).toContain('<a href="https://example.com" target="_blank" rel="noopener">out</a>');
  });

  it("suggests posts on the same topics first", () => {
    const a = { slug: "a", tags: ["Shopify"], date: "2026-11-01" };
    const b = { slug: "b", tags: ["Bakeries"], date: "2026-11-10" };
    const c = { slug: "c", tags: ["Shopify", "Bakeries"], date: "2026-11-05" };
    expect(relatedTo(a, [a, b, c]).map((p) => p.slug)).toEqual(["c", "b"]);
    expect(slugify("Café & bakery: 10 tips!")).toBe("cafe-bakery-10-tips");
    expect(readingMinutes("word ".repeat(660))).toBe(3);
  });

  it("builds a page for every post, the index, topics, a feed, the sitemap and robots.txt", () => {
    const dir = mkdtempSync(join(tmpdir(), "blog-"));
    const content = join(dir, "content");
    mkdirSync(content);
    writeFileSync(join(content, "a.md"), post("Post A", "2026-11-10", "Shopify"));
    writeFileSync(join(content, "b.md"), post("Post B", "2026-11-12", "Shopify, Bakeries"));
    writeFileSync(join(content, "later.md"), post("Not yet", "2026-12-25", "Shopify")); // future: waits
    writeFileSync(join(content, "_draft.md"), post("Draft", "2026-11-01", "Shopify")); // drafts: skipped
    const out = join(dir, "dist");
    expect(build({ contentDir: content, outDir: out, today: "2026-11-18" })).toEqual({ posts: 2, topics: 2 });

    const a = readFileSync(join(out, "blog/a/index.html"), "utf8");
    expect(a).toContain("<title>Post A | Stavoz</title>");
    expect(a).toContain('<link rel="canonical" href="https://stavoz.app/blog/a/">');
    expect(a).toContain('"@type":"BlogPosting"');
    expect(a).toContain('href="/blog/b/"'); // related and next links
    expect(a).toContain('href="/signup"');
    expect(existsSync(join(out, "blog/later/index.html"))).toBe(false);
    expect(existsSync(join(out, "blog/draft/index.html"))).toBe(false);
    expect(readFileSync(join(out, "blog/index.html"), "utf8").indexOf("Post B")).toBeLessThan(readFileSync(join(out, "blog/index.html"), "utf8").indexOf("Post A")); // newest first
    expect(readFileSync(join(out, "blog/topic/bakeries/index.html"), "utf8")).toContain("Post B");
    expect(readFileSync(join(out, "sitemap.xml"), "utf8")).toContain("<loc>https://stavoz.app/blog/a/</loc><lastmod>2026-11-10</lastmod>");
    expect(readFileSync(join(out, "robots.txt"), "utf8")).toContain("Sitemap: https://stavoz.app/sitemap.xml");
    expect(readFileSync(join(out, "blog/feed.xml"), "utf8")).toContain("<title>Post B</title>");
  });

  it("checks every real post reads correctly", () => {
    const posts = readPosts(join(import.meta.dirname, "..", "content", "blog"));
    expect(posts.length).toBeGreaterThanOrEqual(5);
    for (const p of posts) {
      expect(p.description.length).toBeLessThanOrEqual(170); // Google shows about 155–160 characters
      expect(p.title.length).toBeLessThanOrEqual(80);
      // internal links point at posts that exist
      for (const [, slug] of p.body.matchAll(/\]\(\/blog\/([a-z0-9-]+)\/\)/g)) expect(posts.map((x) => x.slug)).toContain(slug);
    }
  });
});

describe("images for Google", () => {
  it("doesn't bounce past the header and footer on a computer (phones keep pull-to-refresh)", () => {
    const post = { slug: "p", title: "T", description: "D", date: "2026-12-01", tags: [], body: "Hi", html: "<p>Hi</p>", headings: [], minutes: 1 };
    const html = postPage(post, [post]);
    expect(html).toContain("@media(min-width:768px){html,body{overscroll-behavior-y:none}}");
  });

  it("ends each post with a private question box", () => {
    const html = askBox("how-to-po");
    expect(html).toContain('data-post="how-to-po"');
    expect(html).toContain('fetch("/api/blog/question"');
    expect(html).toContain('name="website" tabindex="-1"'); // hidden from people, filled in by bots
    expect(html).toContain('href="/privacy"');
  });

  it("lists a post's own pictures in the sitemap", () => {
    const body = "Intro\n\n![A filled-in PO](/images/po.jpg)\n\n![again](/images/po.jpg) ![outside](https://x.com/a.png)";
    expect(postImages(body)).toEqual(["/images/po.jpg"]);
    const xml = sitemap([{ slug: "p", updated: "2026-12-07", body }], [], "2026-12-07");
    expect(xml).toContain("<loc>https://stavoz.app/blog/p/</loc><lastmod>2026-12-07</lastmod><image:image><image:loc>https://stavoz.app/images/po.jpg</image:loc></image:image>");
  });

  it("lists the home page screenshots in the sitemap", () => {
    const xml = sitemap([], [], "2026-11-30");
    expect(xml).toContain('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"');
    for (const i of HOME_IMAGES) expect(xml).toContain(`<image:loc>https://stavoz.app${i}</image:loc>`);
    expect(xml.match(/<image:image>/g)).toHaveLength(HOME_IMAGES.length);
  });

  it("gives every post the large preview picture", () => {
    const post = parsePost("---\ntitle: Counting stock\ndescription: How to count stock quickly.\ndate: 2026-11-01\n---\nCount it.", "counting-stock.md");
    const html = postPage(post, [post]);
    expect(html).toContain('content="https://stavoz.app/images/stavoz-og.jpg"');
    expect(html).toContain('name="twitter:card" content="summary_large_image"');
  });
});
