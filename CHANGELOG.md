# Changelog

## Unreleased

- Amounts are shown in the currency the page shows, written the same way. Before, a price of €27.50 on amazon.com appeared as $27.50 in the pop-up.
- Coupons, the drop since you added an item and the 1-year low are also read when Amazon shows prices in another currency.
- An amount in another currency than the price is ignored, so two currencies are never compared.
- "$ saved", "Saved at least $" and "$ dropped since added" name the currency of the results on the page.
- Wishlists: when the price or the drop inside an item changes, the badge is worked out again.
- Wishlists: a badge that Amazon removes comes back, and one that something else on the page keeps removing is left out.
- The count in the status line follows when you delete a wishlist item or when Amazon takes results out.
- A result or item whose price changed while Amazon had it out of the page gets the right badge when it comes back.
- Switching off also cleans results and items that Amazon has taken out of the page and puts back later.
- After Firefox updates the add-on, open search and wishlist tabs keep working, with one set of controls and badges, and still go back to Amazon's order.
- After Firefox updates the add-on, open product tabs have one "Explain this price" card, and it works.
- "Add next 3 pages" waits up to 5 seconds when Amazon has the results out of the page as a new page arrives. If they do not come back, it says so.
- "Add next 3 pages" says so when Amazon's link to the next page cannot be read. The first click did nothing, and the second said that this was the last page.
- "Load the whole list" no longer says that the whole list is loaded when Amazon answers with an error page. It says that more items could not be loaded, and you can try again.
- When you cancel and start loading again at once, there is still at least a second between two requests.
- When Amazon sends a request on to another site, the request ends there. It used to follow.
- Your settings are no longer lost or changed back when you use several tabs or devices, or when the browser cannot read them for a moment. The settings you have now are kept.
- The pop-up says so when a choice could not be saved.
- A number box shows the new number after a reset or a change in another tab, also while the cursor is in it.
- Holding an arrow key in a number box no longer uses up the number of times a browser lets settings be saved. The number is used once you stop.

## 1.0.1 (2026-12-23)

- "Add next 3 pages" no longer leaves out a result whose only copy on the page is a hidden sponsored one.
- "Add next 3 pages" stops when Amazon shows other results or Discount Sorter is switched off, and then starts again from zero for the new results.
- "Add next 3 pages" works for searches that contain the word "captcha", and tracking codes in the address no longer end it.
- The page no longer jumps to the top when "Add next 3 pages" or "Load the whole list" ends.
- Results that Amazon redraws, inserts or replaces keep Amazon's order, also after you sort them and go back.
- Wishlists: an item you drag stays where you drop it.
- Switching off restores the order, takes away the controls and badges, and stops any loading.
- When the price inside a result changes, for example for another color, the badge is worked out again.
- A badge keeps its focus and its open pop-up when only the title of the result changes.
- Discount Sorter stops putting a badge back when something else on the page keeps removing it.
- Product pages: "Explain this price" follows the 1-year low and the kind of reference price, also when Amazon adds or changes them later.
- The price after a % coupon is right to the cent. It was sometimes one cent too low.
- Prices with a space in the thousands, such as "1 299,99 $" on amazon.ca in French, are read in full.
- Shift+Tab right after opening a pop-up stays inside it.
- The number boxes show the number in use when the one you typed is out of range.
- Faster on long pages: ordering moves only the results that change place.

## 1.0.0 (2026-12-03)

First release.

- Search results on amazon.com, amazon.ca, amazon.co.uk and amazon.com.au show the real % off and the price it is measured against: List, Typical, Was, RRP or the lowest price in 30 days.
- Subscribe & Save "One-Time Price", used items' "New Price", unit prices and "See price in cart" items are not counted as discounts.
- Coupons and UK vouchers in Amazon's current and older wording, with the price after the coupon.
- Chips for Prime-only prices, large discounts off a List price ("Check price history"), the 30-day low and deal types. At most three items per card.
- A pop-up on each badge explains the number in Amazon's own terms, shows the coupon math and the 1-year low, and links to Amazon's price history.
- A control strip above the results: order these results by % off, amount saved or price after coupon; at least X% off; hide sponsored results; Amazon's own % off filter, or its "All Discounts" filter where the page has no % off links; more filters for amount saved, coupons only, deals only and dim instead of hide; a status line and a way back to Amazon's order.
- "Add next 3 pages" merges the next result pages into the current one, only when you ask, one page at a time, up to 3 pages per search, and stops at any captcha or sign-in page.
- "Explain this price" on product pages.
- Wishlists: badges that lead with the drop since you added the item, ordering, discounted only, and loading the whole list.
- Toolbar pop-up with on/off, defaults, compact badges, help and a link to report a problem.
- Works with the keyboard and screen readers, meets AA contrast, and follows high contrast mode.
- Firefox 140 and later (Manifest V2), Chrome (Manifest V3) and a userscript.
