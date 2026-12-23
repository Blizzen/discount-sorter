# Discount Sorter

Shows the real % off on Amazon search results, wishlists and product pages.

Works on amazon.com, amazon.ca, amazon.co.uk and amazon.com.au, in Firefox (140 and later), Chrome, and as a userscript.

Not affiliated with or endorsed by Amazon.

<!-- Screenshots go here -->

## What it does

### Search results

Every result gets a small row just above its price:

- **The discount and what it is measured against**, for example "−33% vs Typical". A compact "−33%" is a setting.
- **A coupon chip** when the item has a coupon or voucher.
- **One trust signal**, in this order: "Prime-only price", "Check price history" (60% or more off a List price), "Lowest in 30 days", or the deal type.

Select the badge to see how the number was worked out: what the reference price means in Amazon's own terms, the coupon math, Amazon's 1-year low for the item, and a link to Amazon's price history.

The strip above the results lets you:

- **Order these results** by % off, amount saved or price after coupon. This only reorders the results already on the page. Amazon's own "Sort by" runs a new search. "Back to Amazon's order" undoes it.
- Show only results **at least X% off**, hide **sponsored** results, or use Amazon's own **% off filter** (where Amazon shows no "% off or more" links, its "All Discounts" filter instead).
- Under **More filters**: a minimum amount saved, coupons only, deals only, and dim instead of hide.
- **Add next 3 pages** to the current page, so the order covers more results. It runs only when you select it, loads one page at a time 1 to 3 seconds apart, can be cancelled, and stops at any captcha or sign-in page. Added results are tagged with their page number, for example "p.3". It adds up to 3 pages per search; after that, a link continues on Amazon's next page.

### Product pages

An **Explain this price** card under the price, closed until you open it. It covers the reference price, the savings, the coupon math, the 30-day low, the 1-year low and Prime-only prices.

### Wishlists

A strip above the list. Badges lead with how much the price has dropped since you added the item. Order the list by % dropped, amount dropped or current % off, show discounted items only, or load the whole list.

## How prices are read

Amazon uses several reference prices. Discount Sorter always says which one a discount is measured against.

| Label      | What it means                                                                                                           |
| ---------- | ----------------------------------------------------------------------------------------------------------------------- |
| Typical    | The median price customers paid on Amazon over the last 90 days.                                                        |
| Was        | An older name for the typical price.                                                                                    |
| List / RRP | The maker's or seller's suggested price. Amazon shows it only when recent sales or another retailer's price back it up. |
| 30-day low | The lowest price on Amazon over the last 30 days.                                                                       |

These are not discounts and are ignored: Subscribe & Save "One-Time Price", the "New Price" shown on used items, unit prices such as "$0.54/Count", and items that show "See price in cart".

When a card shows more than one reference price, the order of preference is Typical, Was, List or RRP, then the 30-day low.

Amounts are shown in the currency Amazon shows you, also when that is not the store's own. Two currencies are never compared.

The badge shows the price now against the reference price. Ordering and the "at least X% off" filter also count the coupon, measured from the reference price, or from the current price when there is none.

## Privacy

Discount Sorter collects nothing and talks only to the Amazon page you are on. There are no analytics, no affiliate tags and no requests to other sites. Settings are stored in your browser and synced by it. See [PRIVACY.md](PRIVACY.md).

## Install

- **Firefox:** from Mozilla's add-on site.
- **Chrome:** from the Chrome Web Store.
- **Userscript:** install `discount-sorter.user.js` from the release page with a userscript manager.

## Report a problem

Open an issue: https://github.com/Blizzen/discount-sorter/issues

Please include the store (for example amazon.co.uk), the kind of page, and what you expected to see. If the browser console (F12) has a line that starts with "Discount Sorter:", please include it too.

## Development

The files the browser loads are plain JavaScript and CSS in `src/`, loaded in the order the manifest lists. Nothing is bundled or generated. Firefox (Manifest V2) and Chrome (Manifest V3) use the same files; only the manifest differs.

```
npm install
npx playwright install chromium firefox
npm run lint       # ESLint, Prettier and a text check
npm run lint:ext   # Mozilla's web-ext lint on the Firefox package
npm test           # unit tests (node:test)
npm run test:e2e   # browser tests, on the code in src/ now
npm run package    # dist/: Firefox and Chrome zips with fixed timestamps, and the userscript
```

The browser tests run the Chrome extension in Chromium, the userscript in Playwright's Firefox, and the Firefox add-on in your own Firefox (140 or later): `firefox` on the PATH, or the program that `FIREFOX_BINARY` points to. Without one, the add-on tests are skipped. Every request is answered from `test/fixtures/` or refused, so no test reaches Amazon. To run one group, use `npx playwright test --project` with `chromium-extension`, `firefox-userscript` or `firefox-addon`.

To change the version, run `npm version 1.2.3 --no-git-tag-version`. It updates `package.json`, `package-lock.json` and both manifests.

Layout:

- `src/lib/` shared parts: `stores.js` (what differs between the stores), `money.js` (reading and writing amounts), `price.js` (what price labels and coupons mean, and the discount math), `card.js` (reading Amazon's markup), `order.js` (ordering and filters), `list.js` (what search results and wishlists share: numbering, badges, moving items, watching the page and cleaning up), `loader.js` (loading more pages one at a time, and the line that shows it), `badge.js` and `popover.js` (badges and the pop-up), `settings.js`, `env.js` (storage and same-site requests), `history.js` (1-year low, captcha and sign-in checks).
- `src/pages/` one file per page type: `search.js`, `scan.js`, `product.js`, `wishlist.js`.
- `src/popup/` the toolbar pop-up.
- `test/` unit tests, browser tests, and the pages they run on: made-up test pages that copy the structure of Amazon's pages, and real Amazon pages in `test/fixtures/real/`, saved and scrubbed of personal and session data. `node test/fixtures/build.js` rebuilds the made-up pages.
- `scripts/` packaging, the userscript build, the version change and the text check.

In Firefox, load `dist/firefox/manifest.json` from `about:debugging`. In Chrome, load `dist/chrome` as an unpacked extension.

## License

[MIT](LICENSE). Copyright (c) 2026 Blizzen.
