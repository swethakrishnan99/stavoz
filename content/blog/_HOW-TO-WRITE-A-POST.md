# How to add a blog post

Files starting with `_` are drafts and never published (like this one).

1. Make a new file in this folder. Its name becomes the address:
   `stock-for-candle-makers.md` → https://stavoz.app/blog/stock-for-candle-makers/
   Use the words people would type into Google, separated by dashes.
2. Start it with this header, then write in Markdown:

   ---
   title: Inventory for candle makers: wax, wicks and cost per candle
   description: One or two sentences, under about 155 characters. This is what Google shows under the title.
   date: 2026-12-01
   tags: Makers, Recipes and costing
   ---

3. Use `## Headings` for each part (they make the "In this post" list), and link to other
   posts like `[how to set a reorder point](/blog/reorder-point-formula/)`.
4. A date in the future waits: the post goes live with the first site build on or after that day.
5. Commit and push. Cloudflare builds the site and the post goes live with the sitemap updated.

Tips for being found on Google:
- One question per post, answered fully. Put the main words in the title, the first paragraph and a heading.
- Link each new post to two or three older ones, and add a link back from an older one.
- Re-read old posts every few months; change `updated:` when you improve them.
