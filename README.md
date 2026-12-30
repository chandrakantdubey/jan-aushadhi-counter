# Jan Aushadhi counter

A person holding a medicine strip enters the salt, strength, pack and price printed on it. The counter finds the same salt, strength and pack on the official Jan Aushadhi Product and MRP List and shows the rupee gap. Code does the matching and the subtraction. The model reads a pasted strip and explains the row. It never states an MRP or a gap itself, and it never advises a change of medicine.

This is an entry for the Open Agentic Web Challenge. It is two static open agentic websites on two origins, built on the [agentic-web](https://github.com/cognizant-ai-labs/agentic-web) runtime (Apache-2.0).

| Site | Role | Live URL |
| --- | --- | --- |
| Counter | Submission site. Strip form, match, rupee gap, monthly cost, saved rows, chat. | https://chandrakantdubey.github.io/jan-aushadhi-counter/ |
| Price list | Second origin. Publishes the dated official table, and shares read-only bridge actions with other agentic sites. | https://bluerabbit1504.github.io/ |

## What it does

- Matches salt, strength and pack, not brand names. Several salts, grams or micrograms, salt forms such as hydrochloride, and release types (SR, ER, gastro-resistant) are handled. A modified-release strip never matches a plain row.
- Gives each outcome its own screen: one exact row, several rows to choose from, a pack that is not listed, a strength that is not listed, only another release type listed, a salt that is not on the list (with look-alike names, never a match), a row with no MRP yet, and bad input.
- Shows the rupee gap against the typed strip price, and a month's cost when a tablet count is entered. Arithmetic is in whole paise.
- **Brand search.** A visitor who knows only the brand types it. The counter fills the form with the dataset's salts, strengths and pack, tells the visitor to check them against the strip, and waits for them to press Find. Brand prices are never used.
- **Photo.** A visitor can pick a photo of a strip. It goes only to the AI model they set, with their own key, and fills the form for them to check. Nothing is stored and nothing is looked up until they press Find.
- **My medicines.** Saved rows keep the strip price and a monthly count. The counter adds up a month and a year at the official MRP and at the strip prices, and leaves out any row it cannot count. The list can be printed, shared as text (or on WhatsApp), or copied as a link.
- **Share links.** A result or a list is encoded in the part of the address after `#`, which never reaches a server. A list link holds drug codes, prices and counts, and no name. A visitor who opens one sees it and chooses whether to add it.
- **English, Hindi and Marathi** for the whole interface and for the assistant's replies. The choice is remembered.
- **Installable and offline.** Both sites are installable apps. After one visit the pages, the list and the fonts open with no network. Brand files are cached as they are used.
- Light and dark themes, self-hosted fonts, a phone-first layout, and print styles for the list.
- Works with no AI key. The chat is optional and uses the visitor's own key or Otari.
- After a consent dialog, asks the price-list site on the second origin for the same row. The request carries salt, strength and pack. The strip price and monthly count stay on the counter. If the price-list site does not answer, the counter says so and answers from its own copy.
- Clearing saved medicines asks first and is marked `irreversible`.

## How it uses the spec

- `agent-manifest.json`, a public resolved network file and `links.json` on each site, with CORS open.
- Counter agents: `counter_assistant` (reads, lookup, save, partner call) and `saved_rows_keeper`, which alone can run the `irreversible` clear action.
- Site actions: `get_counter_state` (read), `find_brand` (read), `find_price` (write), `save_row` (write), `clear_saved_rows` (irreversible). The model cannot change a mark.
- Peer call: the counter's network lists `https://bluerabbit1504.github.io/price_list_desk` as a tool and the origin in `allowed_peers`. The runtime's consent card appears before anything is sent. The page's own button uses the partner's bridge after its own consent dialog.
- Bridge: the price-list site shares `lookup_row`, `search_list` and `get_list_info` (all `read`) with every site. They take no price and no personal detail.
- Grounding: the instructions say facts come only from tool results, and the tools return numbers computed by code.

## Linked site

The counter calls the price-list site's network, `https://bluerabbit1504.github.io/price_list_desk`.

- The consent card names the price-list site and shows the first 140 characters of the request. **Always allow** skips the card for every partner on that host until the page reloads.
- A request holds the salt, strength and pack. The assistant is told never to include the strip price or monthly count, though the runtime does not filter the request, so the visitor checks the card.
- The partner's network runs in the visitor's browser on the visitor's key, with only the reads its bridge shares. A call costs more than the card's token estimate.
- Locally, the two sites run on `127.0.0.1:8080` and `localhost:8081`, so each is its own origin and the key cookie does not cross.

## Data

**Prices.** The source is the official [Product and MRP List](https://janaushadhi.gov.in/product-portfolio/product-mrp-list). The official site limits cross-site reads and its API returned errors, so a visitor's browser cannot read it live. `scripts/scrape_snapshot.mjs` drives the page in headless Chromium, pages through all rows, checks serial numbers 1 to N, and writes `data/snapshot.json` with the capture date and a SHA-256 over the rows. The shipped snapshot has 2,453 rows captured on 30 Dec 2026, of which 2,100 have an MRP and 353 do not. Both sites verify the hash in the browser before they answer. A refresh is written only when the known rows are still present and the codes are unique.

**Brands.** `scripts/build_brands.mjs` builds the brand index from the [Indian Medicine Dataset](https://github.com/junioralive/Indian-Medicine-Dataset) (MIT licence), about 252,000 brands. It keeps only the brand name, composition, pack label and discontinued flag, and does not copy prices, descriptions or side effects. The index is split into 688 small files by the first two letters of the name, so a search loads one file of about 100 KB compressed. Each file's SHA-256 is in `index.json` and is checked before use.

Things to know about the brand data:

- The dataset is a community scrape of an online pharmacy, not an official source. Brands can be wrong or out of date. The counter says so and asks the visitor to check the salt on the strip.
- For two-salt brands the dataset lists no full composition, so a brand with a third salt can look like a two-salt one. Those brands are flagged "the dataset may list fewer salts than the strip".
- Check the dataset's provenance and terms before you rely on it commercially.

```
npm run snapshot                  # re-read the official list
node scripts/build_brands.mjs     # re-read the brand dataset
```

A monthly workflow (`refresh.yml`) runs both and opens a pull request if anything changed. The official site may refuse automated runs from GitHub's servers, in which case the job fails and nothing is changed.

## Shared module

`shared/matcher.js` is one file with no imports. Given a snapshot, `new Matcher(snapshot).lookup({salt, strength, pack, price, perMonth})` returns the official row or a clear miss. Another site can copy it, or call the price-list bridge. It is served at `https://bluerabbit1504.github.io/js/matcher.js` with the snapshot at `/data/snapshot.json`.

## Run and test

Needs Node 22 or newer, and Chromium for the browser checks. The build uses the agentify skill from a clone of agentic-web next to this folder (`../agentic-web`), or set `AGENTIC_WEB_SKILL`.

```
npm test               # builds the local sites, then unit and integration tests
npm run build:local    # sites for this machine, in dist/local
npm run serve          # counter on http://127.0.0.1:8080, price list on http://localhost:8081
npm run e2e            # browser walk-through of both sites (needs npm run serve running)
npm run check:local    # build, serve, challenge Stage 1 checker on both sites, then the walk-through
npm run build          # production sites, in deploy/
node scripts/make_icons.mjs   # re-render the app icons
```

The challenge's Stage 1 check, from a clone of agentic-web:

```
node conformance/check_site.mjs https://chandrakantdubey.github.io/jan-aushadhi-counter/
node conformance/check_site.mjs https://bluerabbit1504.github.io/
CONFORMANCE_OTARI_API_KEY=<key> node conformance/check_site.mjs <url>   # adds the one real model request
```

## Layout

```
shared/        matcher, brands, links, basket, i18n and strings, snapshot hashing, base stylesheet, fonts, service worker
data/          snapshot.json (the pinned official list) and brands/ (the brand index)
sites/counter  counter page, actions, network source
sites/pricelist price-list page, actions, bridge, network source
runtime/       agentic-web browser runtime, copied unchanged
scripts/       build, local server, scraper, browser walk-through
tests/         unit and integration tests
deploy/        built production sites (committed; what the hosts serve)
```

## Limits

- Tab-scoped: the assistant does nothing after the tab closes.
- A partner that accepts the connection and never answers leaves the chat waiting. The page's own button times out after 10 seconds and says the partner did not answer.
- `write` actions run without a dialog. Saving a row is the only one that stores anything, and the visitor can remove it.
- The photo reader sends the photo to whichever model the visitor chose. A model that cannot read images gives an error, and the form stays as it was. It has been tested with a stand-in model, not with a real one.
- The list is a copy. Prices on the official list can change after the capture date, and a Kendra may not stock a product.
- The network file, including instructions, is public.
- This is an independent project. It is not run by the scheme, and the counter gives no medical advice.

## Hosting

Both sites are static, so any static host works. Each needs its own origin.

- Now: the counter is deployed from `deploy/counter` by the Pages workflow, and the price list is published to its own repository with `scripts/publish_pricelist.sh`.
- Vercel: see [docs/deploy-vercel.md](docs/deploy-vercel.md). Each built site carries a `vercel.json` with the right headers, and `npm run build` takes `--counter-base` and `--pricelist-origin` for your own addresses.
- Every host must send `Access-Control-Allow-Origin: *` on the manifest, network file, `links.json` and data files. `_headers` (Netlify) and `vercel.json` hold the rules, and GitHub Pages sends the header by default.

## Translations

The Hindi and Marathi text was written for this project and has not been reviewed by a native speaker. Have one read `shared/strings.js` before wide release. The tests check that every sentence exists in all three languages with the same placeholders.

## License

Apache-2.0. The runtime in `runtime/` is from agentic-web and keeps its `LICENSE.txt`. The fonts in `shared/fonts/` (Inter and Noto Sans Devanagari) are under the SIL Open Font License, with their licence texts beside them. The brand data comes from an MIT-licensed dataset, credited above.
