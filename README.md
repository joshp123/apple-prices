# Apple Prices

A world map of Apple hardware prices, including tax.

## Data

[Download the public price snapshot](https://appleprices.jjpcodes.com/data/price-snapshot.binpb) and decode it as `PriceSnapshot` using [the schema](proto/apple_prices/v1/price_snapshot.proto). It covers standard configurations in 40 Apple online stores, Macau's published base prices, US state and Canadian provincial sales taxes and California's recycling fee.

For each shelf price, `price_in_hundredths` is the local amount in hundredths. Divide `converted_price.us_dollars_in_hundredths` by 100 for dollars. [Request euros](https://appleprices.jjpcodes.com/data/price-snapshot.binpb?in=EUR) to get the same prices with `converted_price.display_currency_in_hundredths` in euro cents. The download includes the dates of the Apple and currency checks. Exchange rates stay on the server.

Prices come only from Apple's own pages. US sales tax is the Tax Foundation's population-weighted average of state and local rates (mid-2026); Canadian tax is the Canada Revenue Agency's GST/HST plus provincial sales tax. Canadian provincial recycling fees are not included.

Run the scrape from the project root and check a random sample against Apple's part pages.

```sh
devenv shell -- npm ci
devenv shell -- node tools/scrape-apple-prices.ts
devenv shell -- node tools/check-prices-against-apple.ts 3
```

A full scrape takes 15 to 60 minutes, because Apple throttles bursts of requests. It refuses to write a snapshot if a price it had last time is now missing; rerun it, or pass `--accept-missing-prices` once you have checked Apple's page. `devenv shell -- node tools/print-snapshot.ts [product-id]` prints coverage.

## Site

For a quick local preview, run `devenv shell -- node tools/scrape-apple-prices.ts --rates-only`. This adds current rates to the bundled catalogue or your most recent scrape. Both commands write `data/latest.binpb`, which stays out of Git.

`web/` is the page and `hosting/lambda.ts` serves the HTML and share pictures. The browser decodes the same snapshot with the generated protobuf bindings and works out every price with `src/territory-prices.ts`. A link such as `/iphone-18-pro/6.3in-256gb?me=NL&vs=JP&in=EUR` carries the product, configuration, the visitor's place, the compared place and the currency. The server answers it with the page and the tags that make X show that link's own share card, which it draws as SVG (`src/share-card-svg.ts`) and renders to PNG with resvg.

```sh
devenv shell -- node hosting/build.mjs                  # writes dist/static and dist/function.zip
devenv shell -- node hosting/preview.mjs 8787           # serves the build with local data
devenv shell -- node tools/check-site-in-browser.ts http://127.0.0.1:8787 /tmp/apple-prices-photographs
```

The last command uses the site as a visitor would, in a headless browser, by mouse and by keyboard, and photographs every state at laptop and phone size plus the server's share cards.

The pictures the site ships are in `assets/`, each written by a tool: flags by `tools/build-flags.ts` (licences in `assets/flags/LICENCES.md`), the map by `tools/build-map-geometry.ts` (`assets/map/LICENCE.md`), the share card's Inter fonts by `tools/build-fonts.ts` (`assets/fonts/OFL-Inter.txt`), and where the product sits in each Apple photo, with a small copy of each photo for the share card, by `tools/measure-product-photos.ts`. The page loads its product photo from Apple's image server.

## Deploy

CloudFront serves the versioned assets in `dist/static/` from private S3 storage. It sends other requests to a regional Lambda function. The cache key for pages and cards includes `me`, `vs`, `in` and `tax`. The country lookup varies by viewer country.

Build with `devenv shell -- node hosting/build.mjs`. Upload the assets before deploying `dist/function.zip` so both versions work during the rollout. Keep older versioned assets until cached pages have expired. The function reads the private snapshot at `PRICE_KEY` in `PRICE_BUCKET` and uses `SITE_ORIGIN` for preview links.

The publisher refreshes rates daily and checks Apple's prices weekly. It replaces the private snapshot only when validation succeeds. Product launches and tax changes require a separate catalogue or tax table update.

---

[For AI agents](https://jjpcodes.com/agents/apple-prices/)
