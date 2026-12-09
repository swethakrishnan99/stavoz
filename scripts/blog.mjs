// Builds the blog as plain HTML pages (no JavaScript needed to read them), so search engines see
// every post straight away. Runs after `vite build`:
//
//   content/blog/<slug>.md  →  dist/blog/<slug>/index.html
//                           →  dist/blog/index.html          (all posts, newest first)
//                           →  dist/blog/topic/<tag>/index.html
//                           →  dist/blog/feed.xml            (RSS)
//                           →  dist/sitemap.xml, dist/robots.txt
//
// A post starts with a few lines between --- marks:
//   title: How to set a reorder point
//   description: One or two sentences for Google and link previews (about 150 characters).
//   date: 2026-11-18
//   updated: 2026-12-01        (optional)
//   tags: Reordering, Small shops
import { readdirSync, readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { Marked } from "marked";

export const SITE = "https://stavoz.app";
const BRAND = { navy: "#0f1e3d", navyText: "#c9d2e6", accent: "#c93d31", accentDark: "#9e2c22", cream: "#f6f4f1", ink: "#0f1e3d", muted: "#5f5b66", line: "#eae4de" };
/** The app's public pages, for the sitemap */
export const PUBLIC_PAGES = ["/", "/pricing", "/help", "/privacy", "/terms"];

// ── Reading posts ─────────────────────────────────────────────────────────────────────────────

export const slugify = (text) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&#?[a-z0-9]+;/gi, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** Splits the --- header from the text and reads its lines */
export function parsePost(source, file = "post.md") {
  const m = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) throw new Error(`${file}: a post must start with a --- header`);
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z]+):\s*(.*)$/);
    if (kv) meta[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, "");
  }
  for (const need of ["title", "description", "date"]) if (!meta[need]) throw new Error(`${file}: missing "${need}"`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.date)) throw new Error(`${file}: date must look like 2026-11-18`);
  return {
    slug: slugify(basename(file, ".md")),
    title: meta.title,
    description: meta.description,
    date: meta.date,
    updated: meta.updated || meta.date,
    tags: (meta.tags || "").split(",").map((t) => t.trim()).filter(Boolean),
    body: m[2].trim(),
  };
}

const escape = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const words = (md) => md.replace(/[#>*_`[\]()!-]/g, " ").split(/\s+/).filter(Boolean).length;
export const readingMinutes = (md) => Math.max(1, Math.round(words(md) / 220));
export const longDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-CA", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Markdown → HTML; headings get ids (for the contents list), outside links open in a new tab */
export function renderPost(md) {
  const toc = [];
  const marked = new Marked({
    gfm: true,
    renderer: {
      heading({ tokens, depth }) {
        const html = this.parser.parseInline(tokens);
        const text = html.replace(/<[^>]+>/g, ""); // already HTML-safe
        const id = slugify(text);
        if (depth === 2) toc.push({ id, text });
        return `<h${depth} id="${id}">${html}</h${depth}>\n`;
      },
      link({ href, title, tokens }) {
        const text = this.parser.parseInline(tokens);
        const outside = /^https?:\/\//.test(href) && !href.startsWith(SITE);
        return `<a href="${escape(href)}"${title ? ` title="${escape(title)}"` : ""}${outside ? ' target="_blank" rel="noopener"' : ""}>${text}</a>`;
      },
    },
  });
  return { html: marked.parse(md), toc };
}

/** Posts that share the most topics, then the newest */
export function relatedTo(post, all, n = 3) {
  return all
    .filter((p) => p.slug !== post.slug)
    .map((p) => ({ p, shared: p.tags.filter((t) => post.tags.includes(t)).length }))
    .sort((a, b) => b.shared - a.shared || (a.p.date < b.p.date ? 1 : -1))
    .slice(0, n)
    .map((x) => x.p);
}

// ── Page parts ────────────────────────────────────────────────────────────────────────────────

const LOGO = `<svg width="30" height="30" viewBox="0 0 120 120" aria-hidden="true"><rect width="120" height="120" rx="26" fill="${BRAND.navy}"/><g fill="${BRAND.navy}" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(10 43.2) scale(0.6)"><path d="M38 30 L60 19 L82 30 L60 41 Z"/><path d="M38 30 V56 L60 67 V41 Z"/><path d="M82 30 V56 L60 67 V41 Z"/></g><g transform="translate(38 43.2) scale(0.6)"><path d="M38 30 L60 19 L82 30 L60 41 Z"/><path d="M38 30 V56 L60 67 V41 Z"/><path d="M82 30 V56 L60 67 V41 Z"/></g><g transform="translate(24 19.2) scale(0.6)"><path d="M38 30 L60 19 L82 30 L60 41 Z"/><path d="M38 30 V56 L60 67 V41 Z"/><path d="M82 30 V56 L60 67 V41 Z"/></g></g><circle cx="92" cy="84" r="17" fill="#F2675A" stroke="${BRAND.navy}" stroke-width="5"/><polyline points="84,84 90,90 100,78" fill="none" stroke="#fff" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const CSS = `
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:${BRAND.ink};background:#fff;line-height:1.65;font-size:17px}
@media(min-width:768px){html,body{overscroll-behavior-y:none}}
a{color:${BRAND.accent}}a:hover{color:${BRAND.accentDark}}
.wrap{max-width:1120px;margin:0 auto;padding:0 20px}
header.site{background:${BRAND.navy};color:#fff}
header.site .wrap{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:64px;flex-wrap:wrap}
.brand{display:flex;align-items:center;gap:10px;color:#fff;text-decoration:none;font:700 22px "Space Grotesk",Inter,sans-serif}
.brand b{color:#f2675a;font-weight:700}
nav.top{display:flex;gap:20px;align-items:center;font-size:15px}
nav.top a{color:${BRAND.navyText};text-decoration:none}nav.top a:hover,nav.top a[aria-current]{color:#fff}
nav.top a.cta{background:${BRAND.accent};color:#fff;padding:8px 14px;border-radius:10px;font-weight:600}
nav.top a.cta:hover{background:${BRAND.accentDark}}
main{padding:40px 0 64px}
.crumbs{font-size:14px;color:${BRAND.muted};margin:0 0 18px}.crumbs a{color:${BRAND.muted}}
h1,h2,h3{font-family:"Space Grotesk",Inter,sans-serif;line-height:1.2;letter-spacing:-.01em}
h1{font-size:clamp(30px,5vw,44px);margin:0 0 14px}
h2{font-size:26px;margin:40px 0 12px;scroll-margin-top:20px}h3{font-size:20px;margin:28px 0 8px}
.lede{font-size:19px;color:${BRAND.muted};margin:0 0 18px;max-width:720px}
.meta{font-size:14px;color:${BRAND.muted};display:flex;flex-wrap:wrap;gap:6px 14px;margin-bottom:28px}
.tags{display:flex;flex-wrap:wrap;gap:8px}
.tag{display:inline-block;font-size:13px;font-weight:600;color:${BRAND.ink};background:${BRAND.cream};border:1px solid ${BRAND.line};border-radius:999px;padding:3px 11px;text-decoration:none}
.tag:hover{color:${BRAND.accent}}
.layout{display:grid;grid-template-columns:minmax(0,1fr) 260px;gap:48px;align-items:start}
@media(max-width:900px){.layout{grid-template-columns:1fr}}
article{max-width:720px}
article p,article li{margin:0 0 14px}article ul,article ol{padding-left:22px}
article img{max-width:100%;border-radius:12px}
article blockquote{margin:20px 0;padding:12px 18px;border-left:4px solid ${BRAND.accent};background:${BRAND.cream};border-radius:0 10px 10px 0}
article table{border-collapse:collapse;width:100%;margin:18px 0;font-size:15px;display:block;overflow-x:auto}
article th,article td{border:1px solid ${BRAND.line};padding:8px 10px;text-align:left}article th{background:${BRAND.cream}}
article code{background:${BRAND.cream};padding:1px 5px;border-radius:5px;font-size:.92em}
article pre{background:${BRAND.cream};padding:14px 16px;border-radius:10px;overflow-x:auto;font-size:13px;line-height:1.5;margin:18px 0}
article pre code{background:none;padding:0;font-size:inherit}
.side{position:sticky;top:20px;display:flex;flex-direction:column;gap:16px}
@media(max-width:900px){.side{position:static}}
.box{border:1px solid ${BRAND.line};border-radius:16px;padding:18px;background:#fff}
.box h2{font-size:16px;margin:0 0 10px}
.toc ol{margin:0;padding-left:18px;font-size:15px}.toc li{margin:4px 0}.toc a{color:${BRAND.ink}}
.try{background:${BRAND.navy};color:#fff;border:0}.try p{color:${BRAND.navyText};font-size:15px;margin:0 0 14px}
.ask{margin:36px 0 8px;padding:22px;border:1px solid ${BRAND.line};border-radius:16px;background:${BRAND.cream}}
.ask h2{margin:0 0 6px;font-size:22px}.ask p{margin:0 0 14px;color:${BRAND.muted};font-size:15px}
.ask label{display:block;font-size:14px;font-weight:600;margin:0 0 4px}
.ask textarea,.ask input{width:100%;font:inherit;font-size:16px;color:${BRAND.ink};background:#fff;border:1px solid #d9d2ca;border-radius:10px;padding:10px 12px;margin:0 0 12px}
.ask textarea{min-height:110px;resize:vertical}
.ask .two{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}@media(max-width:560px){.ask .two{grid-template-columns:1fr}}
.ask .hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.ask button{border:0;cursor:pointer;font:inherit}.ask button[disabled]{opacity:.6;cursor:wait}
.ask .note{font-size:13px;margin:10px 0 0}.ask .msg{font-weight:600;margin:12px 0 0}.ask .msg.err{color:${BRAND.accentDark}}
.btn{display:inline-block;background:${BRAND.accent};color:#fff!important;text-decoration:none;font-weight:600;padding:10px 16px;border-radius:10px}
.btn:hover{background:${BRAND.accentDark}}
.cta-end{margin:40px 0 0;padding:24px;border-radius:18px;background:${BRAND.cream};border:1px solid ${BRAND.line}}
.cta-end h2{margin-top:0}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr));gap:18px}
.card{display:flex;flex-direction:column;gap:8px;border:1px solid ${BRAND.line};border-radius:18px;padding:20px;text-decoration:none;color:${BRAND.ink};background:#fff;transition:border-color .15s,transform .15s}
.card:hover{border-color:${BRAND.accent};transform:translateY(-2px)}
.card h2,.card h3{font-size:20px;margin:0}.card p{margin:0;color:${BRAND.muted};font-size:15px}
.card .more{margin-top:auto;font-weight:600;color:${BRAND.accent};font-size:15px}
.related{margin-top:48px}.related h2{margin-top:0}
.pager{display:flex;justify-content:space-between;gap:16px;margin-top:32px;font-size:15px;flex-wrap:wrap}
footer.site{background:${BRAND.navy};color:${BRAND.navyText};font-size:14px}
footer.site .wrap{display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;padding:28px 20px}
footer.site a{color:${BRAND.navyText};text-decoration:none;margin-left:20px}footer.site a:hover{color:#fff}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
`;

function page({ title, description, path, type = "website", head = "", body, current }) {
  const url = `${SITE}${path}`;
  return `<!doctype html>
<html lang="en-CA">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<meta name="description" content="${escape(description)}">
<link rel="canonical" href="${url}">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta property="og:site_name" content="Stavoz">
<meta property="og:type" content="${type}">
<meta property="og:title" content="${escape(title)}">
<meta property="og:description" content="${escape(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/images/stavoz-og.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:locale" content="en_CA">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="${BRAND.navy}">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<link rel="alternate" type="application/rss+xml" title="Stavoz blog" href="${SITE}/blog/feed.xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Space+Grotesk:wght@600;700&display=swap" rel="stylesheet">
<style>${CSS.replace(/\n/g, "")}</style>
${head}
</head>
<body>
<header class="site"><div class="wrap">
<a class="brand" href="/">${LOGO}<span>Stav<b>oz</b></span></a>
<nav class="top" aria-label="Site">
<a href="/blog/"${current === "blog" ? ' aria-current="page"' : ""}>Blog</a>
<a href="/pricing">Pricing</a>
<a href="/help">Help</a>
<a class="cta" href="/signup">Try it free</a>
</nav>
</div></header>
<main><div class="wrap">
${body}
</div></main>
<footer class="site"><div class="wrap">
<span>© ${new Date().getUTCFullYear()} Stavoz · Inventory for small and home businesses</span>
<span><a href="/blog/">Blog</a><a href="/pricing">Pricing</a><a href="/help">Help</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></span>
</div></footer>
</body>
</html>
`;
}

const jsonLd = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;

function card(p, level = 2) {
  return `<a class="card" href="/blog/${p.slug}/">
<span class="meta" style="margin:0">${longDate(p.date)} · ${readingMinutes(p.body)} min read</span>
<h${level}>${escape(p.title)}</h${level}>
<p>${escape(p.description)}</p>
<span class="more">Read the post →</span>
</a>`;
}

const tagLinks = (tags) => `<div class="tags">${tags.map((t) => `<a class="tag" href="/blog/topic/${slugify(t)}/">${escape(t)}</a>`).join("")}</div>`;

// ── Pages ─────────────────────────────────────────────────────────────────────────────────────

/** "Have a question about this?": sent to /api/blog/question (worker/questions.ts), private, answered by email */
export function askBox(slug) {
  return `<section class="ask" aria-labelledby="ask-h">
<h2 id="ask-h">Have a question about this?</h2>
<p>Ask us anything about this guide or your own stock. Questions are private; we answer by email, and the most useful ones get added to the guide.</p>
<form id="ask-form" data-post="${escape(slug)}" novalidate>
<label for="ask-q">Your question</label>
<textarea id="ask-q" name="question" required minlength="10" maxlength="2000"></textarea>
<div class="two">
<div><label for="ask-name">Name <span style="font-weight:400">(optional)</span></label><input id="ask-name" name="name" maxlength="80" autocomplete="name"></div>
<div><label for="ask-email">Email, for our answer <span style="font-weight:400">(optional)</span></label><input id="ask-email" name="email" type="email" maxlength="200" autocomplete="email"></div>
</div>
<div class="hp" aria-hidden="true"><label for="ask-web">Website</label><input id="ask-web" name="website" tabindex="-1" autocomplete="off"></div>
<button class="btn" type="submit">Send question</button>
<p class="note">We only use your email to answer this question. See our <a href="/privacy">privacy policy</a>.</p>
<p class="msg" role="status" aria-live="polite" hidden></p>
</form>
</section>
<script>
(function () {
  var f = document.getElementById("ask-form"); if (!f) return;
  var opened = Date.now(), msg = f.querySelector(".msg"), btn = f.querySelector("button");
  function say(text, err) { msg.hidden = false; msg.textContent = text; msg.className = "msg" + (err ? " err" : ""); }
  f.addEventListener("submit", function (e) {
    e.preventDefault();
    var el = f.elements, q = el.question.value.trim(), email = el.email.value.trim();
    if (q.length < 10) { say("Please write a little more, so we can answer properly.", true); el.question.focus(); return; }
    btn.disabled = true; btn.textContent = "Sending…";
    fetch("/api/blog/question", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ post: f.dataset.post, question: q, name: el.namedItem("name").value, email: email, website: el.website.value, opened: opened }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw new Error(d.error || ""); }); })
      .then(function () { f.reset(); say(email ? "Thanks! Your question was sent. We'll reply by email." : "Thanks! Your question was sent."); })
      .catch(function (err) { say((err && err.message) || "That didn't send. Please try again, or email hello@stavoz.app.", true); })
      .finally(function () { btn.disabled = false; btn.textContent = "Send question"; });
  });
})();
</script>`;
}

export function postPage(post, all) {
  const { html, toc } = renderPost(post.body);
  const related = relatedTo(post, all);
  const i = all.findIndex((p) => p.slug === post.slug);
  const newer = all[i - 1];
  const older = all[i + 1];
  const path = `/blog/${post.slug}/`;
  const head = [
    `<meta property="article:published_time" content="${post.date}">`,
    `<meta property="article:modified_time" content="${post.updated}">`,
    ...post.tags.map((t) => `<meta property="article:tag" content="${escape(t)}">`),
    jsonLd({
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: post.title,
      description: post.description,
      datePublished: post.date,
      dateModified: post.updated,
      mainEntityOfPage: `${SITE}${path}`,
      url: `${SITE}${path}`,
      image: `${SITE}/icons/icon-512.png`,
      keywords: post.tags.join(", "),
      wordCount: words(post.body),
      author: { "@type": "Organization", name: "Stavoz", url: SITE },
      publisher: { "@type": "Organization", name: "Stavoz", url: SITE, logo: { "@type": "ImageObject", url: `${SITE}/icons/icon-512.png` } },
    }),
    jsonLd({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: `${SITE}/` },
        { "@type": "ListItem", position: 2, name: "Blog", item: `${SITE}/blog/` },
        { "@type": "ListItem", position: 3, name: post.title, item: `${SITE}${path}` },
      ],
    }),
  ].join("\n");
  const body = `<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> › <a href="/blog/">Blog</a> › <span>${escape(post.title)}</span></nav>
<div class="layout">
<article>
<h1>${escape(post.title)}</h1>
<p class="lede">${escape(post.description)}</p>
<div class="meta"><span>By the Stavoz team</span><time datetime="${post.date}">${longDate(post.date)}</time>${post.updated !== post.date ? `<span>Updated <time datetime="${post.updated}">${longDate(post.updated)}</time></span>` : ""}<span>${readingMinutes(post.body)} min read</span></div>
${html}
${askBox(post.slug)}
<section class="cta-end" aria-label="Try Stavoz">
<h2>Try Stavoz free</h2>
<p>Stavoz keeps track of your stock, recipes, supplier orders and customer orders, and works with Shopify and Square. Free for up to 500 items, with your whole team.</p>
<a class="btn" href="/signup">Start free, no card needed</a> &nbsp; <a href="https://demo.stavoz.app">or look around the demo bakery</a>
</section>
${post.tags.length ? `<p style="margin-top:28px"><strong>Topics:</strong></p>${tagLinks(post.tags)}` : ""}
<nav class="pager" aria-label="More posts">${older ? `<a href="/blog/${older.slug}/">← ${escape(older.title)}</a>` : "<span></span>"}${newer ? `<a href="/blog/${newer.slug}/">${escape(newer.title)} →</a>` : ""}</nav>
</article>
<aside class="side">
${toc.length > 1 ? `<nav class="box toc" aria-label="In this post"><h2>In this post</h2><ol>${toc.map((t) => `<li><a href="#${t.id}">${t.text}</a></li>`).join("")}</ol></nav>` : ""}
<div class="box try"><h2 style="color:#fff">Inventory without the spreadsheet</h2><p>Free for up to 500 items. Works on your phone, even offline.</p><a class="btn" href="/signup">Try Stavoz free</a></div>
</aside>
</div>
${related.length ? `<section class="related" aria-labelledby="related-h"><h2 id="related-h">Keep reading</h2><div class="cards">${related.map((p) => card(p, 3)).join("")}</div></section>` : ""}`;
  return page({ title: `${post.title} | Stavoz`, description: post.description, path, type: "article", head, body, current: "blog" });
}

export function indexPage(all, tags) {
  const head = jsonLd({
    "@context": "https://schema.org",
    "@type": "Blog",
    name: "Stavoz blog",
    url: `${SITE}/blog/`,
    description: "Practical guides on inventory, reordering, recipes and selling online for small and home businesses.",
    blogPost: all.map((p) => ({ "@type": "BlogPosting", headline: p.title, url: `${SITE}/blog/${p.slug}/`, datePublished: p.date })),
  });
  const body = `<h1>The Stavoz blog</h1>
<p class="lede">Practical guides on stock, reordering, recipes and selling online, for small shops, makers and home businesses.</p>
${tags.length ? `<nav aria-label="Topics" style="margin:0 0 28px">${tagLinks(tags)}</nav>` : ""}
<div class="cards">${all.map((p) => card(p)).join("")}</div>`;
  return page({ title: "Blog: inventory guides for small businesses | Stavoz", description: "Practical guides on inventory, reordering, recipes and selling online, for small shops, makers and home businesses.", path: "/blog/", head, body, current: "blog" });
}

export function topicPage(tag, posts) {
  const path = `/blog/topic/${slugify(tag)}/`;
  const body = `<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> › <a href="/blog/">Blog</a> › <span>${escape(tag)}</span></nav>
<h1>${escape(tag)}</h1>
<p class="lede">${posts.length} ${posts.length === 1 ? "guide" : "guides"} about ${escape(tag.toLowerCase())}.</p>
<div class="cards">${posts.map((p) => card(p)).join("")}</div>`;
  return page({ title: `${tag}: guides for small businesses | Stavoz`, description: `Guides about ${tag.toLowerCase()} for small shops, makers and home businesses.`, path, body, current: "blog" });
}

export function feed(all) {
  const items = all
    .slice(0, 30)
    .map((p) => `<item><title>${escape(p.title)}</title><link>${SITE}/blog/${p.slug}/</link><guid>${SITE}/blog/${p.slug}/</guid><pubDate>${new Date(`${p.date}T12:00:00Z`).toUTCString()}</pubDate><description>${escape(p.description)}</description></item>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<title>Stavoz blog</title><link>${SITE}/blog/</link><description>Inventory guides for small businesses</description><language>en-ca</language>
${items}
</channel></rss>
`;
}

/** Screenshots on the home page, listed in the sitemap so Google Images finds them */
export const HOME_IMAGES = [
  "/images/stavoz-inventory-dashboard.jpg",
  "/images/stavoz-inventory-app-phone.jpg",
  "/images/stavoz-product-reorder-forecast.jpg",
  "/images/stavoz-purchase-orders-by-supplier.jpg",
  "/images/stavoz-supplier-deliveries.jpg",
  "/images/stavoz-inventory-reports.jpg",
  "/images/stavoz-products-list.jpg",
  "/images/stavoz-og.jpg",
];

/** The site's own pictures used in a post (![alt](/images/x.jpg)), for the sitemap */
export const postImages = (md = "") => [...new Set([...md.matchAll(/!\[[^\]]*\]\((\/[^)\s]+\.(?:jpe?g|png|webp|gif))\)/gi)].map((m) => m[1]))];

export function sitemap(all, tags, today) {
  const url = (loc, lastmod, images = []) =>
    `<url><loc>${SITE}${loc}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}${images.map((i) => `<image:image><image:loc>${SITE}${i}</image:loc></image:image>`).join("")}</url>`;
  const newest = all[0]?.updated ?? today;
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${[...PUBLIC_PAGES.map((p) => url(p, undefined, p === "/" ? HOME_IMAGES : [])), url("/blog/", newest), ...all.map((p) => url(`/blog/${p.slug}/`, p.updated, postImages(p.body))), ...tags.map((t) => url(`/blog/topic/${slugify(t)}/`))].join("\n")}
</urlset>
`;
}

export const robots = () => `User-agent: *
Allow: /
Disallow: /api/

Sitemap: ${SITE}/sitemap.xml
`;

/** Reads every post (drafts, whose file names start with _, are skipped), newest first */
export function readPosts(dir) {
  if (!existsSync(dir)) return [];
  const posts = readdirSync(dir)
    .filter((f) => f.endsWith(".md") && !f.startsWith("_"))
    .map((f) => parsePost(readFileSync(join(dir, f), "utf8"), f));
  const seen = new Set();
  for (const p of posts) {
    if (seen.has(p.slug)) throw new Error(`two posts have the address /blog/${p.slug}/`);
    seen.add(p.slug);
  }
  return posts.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.title.localeCompare(b.title)));
}

export function build({ contentDir, outDir, today = new Date().toISOString().slice(0, 10) }) {
  const posts = readPosts(contentDir).filter((p) => p.date <= today); // future dates wait until their day
  const tags = [...new Set(posts.flatMap((p) => p.tags))].sort((a, b) => a.localeCompare(b));
  const write = (path, text) => {
    const file = join(outDir, path);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, text);
  };
  write("blog/index.html", indexPage(posts, tags));
  for (const p of posts) write(`blog/${p.slug}/index.html`, postPage(p, posts));
  for (const t of tags) write(`blog/topic/${slugify(t)}/index.html`, topicPage(t, posts.filter((p) => p.tags.includes(t))));
  write("blog/feed.xml", feed(posts));
  write("sitemap.xml", sitemap(posts, tags, today));
  write("robots.txt", robots());
  return { posts: posts.length, topics: tags.length };
}

// `node scripts/blog.mjs` (after vite build)
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = join(fileURLToPath(import.meta.url), "..", "..");
  const { posts, topics } = build({ contentDir: join(root, "content", "blog"), outDir: join(root, "dist") });
  console.log(`blog: ${posts} posts, ${topics} topics → dist/blog`);
}
