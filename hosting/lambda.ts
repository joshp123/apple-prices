import { fromBinary, toBinary } from '@bufbuild/protobuf';
import { Resvg, initWasm } from '@resvg/resvg-wasm';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { publicPriceSnapshot } from '../src/public-prices.ts';
import { PriceSnapshotSchema, type PriceSnapshot } from '../src/generated/apple_prices/v1/price_snapshot_pb.js';
import { priceComparison, shareSentence, type Selection } from '../src/price-comparison.ts';
import { productPhotoFor } from '../src/product-photos.ts';
import { postPictureSvg, shareCardHeight, shareCardSvg, shareCardWidth } from '../src/share-card-svg.ts';
import { displayCurrencyCodeFromShareLink, isShareLinkPath, selectionFromShareLink, shareCardPath, shareLinkPath } from '../src/share-link.ts';
import { productNameWithStorage, specLine } from '../src/spec-words.ts';

declare const PAGE_HTML: string;
declare const FLAG_PATHS: Record<string, string>;
declare const SHARE_CARD_FONTS_BASE64: string[];
declare const SHARE_CARD_PRODUCT_PHOTOS_BASE64: Record<string, string>;
const titleAndSharePreviewTagsGap = '<!-- title and share preview tags -->', answerFromServerGap = '<!-- answer from server -->';

async function readPrices() {
  if (!process.env.PRICE_BUCKET) return readFileSync('data/latest.binpb');
  const { GetObjectCommand, S3Client } = await import('@aws-sdk/client-s3');
  const s3 = new S3Client({});
  const result = await s3.send(new GetObjectCommand({ Bucket: process.env.PRICE_BUCKET, Key: process.env.PRICE_KEY }));
  return result.Body!.transformToByteArray();
}

let catalogue: PriceSnapshot | undefined;
let refreshAt = 0;
const conversions = new Map<string, PriceSnapshot>();

async function pricesFor(url: URL) {
  if (!catalogue || Date.now() >= refreshAt) {
    try {
      const current = fromBinary(PriceSnapshotSchema, await readPrices());
      if (!current.products.length || !current.exchangeRates?.rates.length) throw new Error('Empty catalogue');
      catalogue = current;
      conversions.clear();
      refreshAt = Date.now() + 300_000;
    } catch (error) {
      if (!catalogue) throw error;
      refreshAt = Date.now() + 30_000;
    }
  }
  const code = displayCurrencyCodeFromShareLink(url);
  const known = conversions.get(code);
  if (known) return known;
  const prices = publicPriceSnapshot(catalogue, code);
  if (conversions.size >= 5) conversions.delete(conversions.keys().next().value!);
  conversions.set(code, prices);
  return prices;
}

const shareCardFonts = SHARE_CARD_FONTS_BASE64.map(font => Buffer.from(font, 'base64'));
let resvgOnceReady: Promise<void>;
async function renderPng(svg: string): Promise<Uint8Array> {
  await (resvgOnceReady ??= initWasm(readFileSync(new URL('./resvg.wasm', import.meta.url))));
  // Both objects hold WebAssembly memory that only free() gives back.
  const drawing = new Resvg(svg, { font: { fontBuffers: shareCardFonts, defaultFontFamily: 'Inter', loadSystemFonts: false } });
  try {
    const picture = drawing.render();
    try {
      return picture.asPng().slice();
    } finally {
      picture.free();
    }
  } finally {
    drawing.free();
  }
}

type CardDrawing = typeof shareCardSvg;
async function cardPng(snapshot: PriceSnapshot, selection: Selection, drawCard: CardDrawing): Promise<Uint8Array> {
  const comparison = priceComparison(snapshot, selection);
  const productPhoto = productPhotoFor(selection.productId, selection.configurationId);
  const productPhotoDataUrl = `data:image/jpeg;base64,${SHARE_CARD_PRODUCT_PHOTOS_BASE64[productPhoto.imageName]}`;
  return renderPng(drawCard(comparison, { productPhoto, productPhotoDataUrl, flagDataUrls: FLAG_PATHS }));
}

const escapeHtml = (text: string) => text.replace(/[<>&"]/g, character => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[character]!);

const htmlResponse = (html: string, status = 200) => new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' } });

// The page for one link: its own title, the tags that make X and other apps show this link's share card, and the answer in words,
// which is what a visitor reads until the prices load, and all a browser without JavaScript shows.
function pageForShareLink(snapshot: PriceSnapshot, selection: Selection, origin: string): Response {
  const comparison = priceComparison(snapshot, selection);
  const title = `${productNameWithStorage(comparison.product, comparison.configuration)}: what it costs in each country`, sentence = shareSentence(comparison);
  const tags = Object.entries({
    'og:type': 'website', 'og:site_name': 'Apple Prices', 'og:title': title, 'og:description': sentence, 'og:url': origin + shareLinkPath(selection),
    'og:image': origin + shareCardPath(selection), 'og:image:width': String(shareCardWidth), 'og:image:height': String(shareCardHeight),
    // Twitter lays its title over the bottom left corner of the picture, so it is short: it must not reach the rows.
    'twitter:card': 'summary_large_image', 'twitter:creator': '@jjpcodes', 'twitter:title': 'Apple Prices', 'twitter:description': sentence, 'twitter:image': origin + shareCardPath(selection),
  }).map(([name, content]) => `<meta ${name.startsWith('og:') ? 'property' : 'name'}="${name}" content="${escapeHtml(content)}">`);
  const head = [`<title>${escapeHtml(title)}</title>`, `<meta name="description" content="${escapeHtml(sentence)}">`, ...tags].join('\n');
  const answer = `<div class="answer-from-server"><h1>${escapeHtml(comparison.product.productName)}</h1><p>${escapeHtml(specLine(comparison.product, comparison.configuration))}</p><p>${escapeHtml(sentence)}</p>`
    + `<p>Prices are Apple’s own${selection.pricesIncludeTax ? ' and include tax' : ''}. The map and every other price need JavaScript.</p></div>`;
  return htmlResponse(PAGE_HTML.replace(titleAndSharePreviewTagsGap, head).replace(answerFromServerGap, answer));
}

const pageNotFound = () => htmlResponse('<!doctype html><html lang="en-GB"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Page not found</title>'
  + '<body style="font: 17px/1.4 system-ui, sans-serif; margin: 15vh auto; max-width: 30em; padding: 0 1.5em"><h1>There is no page at this address.</h1><p><a href="/">See what Apple’s products cost in each country</a></p>', 404);

export async function serve(url: URL, country?: string): Promise<Response> {
  if (url.pathname === '/api/whereami') {
    return Response.json({ country: country ?? null }, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=86400' } });
  }
  const snapshot = await pricesFor(url);
  if (url.pathname === '/data/price-snapshot.binpb') {
    return new Response(gzipSync(toBinary(PriceSnapshotSchema, snapshot)), {
      headers: { 'Content-Type': 'application/x-protobuf', 'Content-Encoding': 'gzip', 'Cache-Control': 'public, max-age=300' },
    });
  }
  const card = /^\/(share-card|post-picture)(\/[^/]+\/[^/]+)\.png$/.exec(url.pathname);
  if (card && isShareLinkPath(snapshot, card[2])) {
    const draw = card[1] === 'share-card' ? shareCardSvg : postPictureSvg;
    const png = await cardPng(snapshot, selectionFromShareLink(snapshot, url), draw);
    return new Response(png, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=300' } });
  }
  if (url.pathname === '/' || isShareLinkPath(snapshot, url.pathname)) {
    return pageForShareLink(snapshot, selectionFromShareLink(snapshot, url), url.origin);
  }
  return pageNotFound();
}

type LambdaRequest = { rawPath: string; rawQueryString: string; headers: Record<string, string> };

export async function handler(event: LambdaRequest) {
  const url = new URL(process.env.SITE_ORIGIN!);
  url.pathname = event.rawPath;
  url.search = event.rawQueryString;
  const response = await serve(url, event.headers['cloudfront-viewer-country']);
  return {
    statusCode: response.status,
    headers: Object.fromEntries(response.headers),
    isBase64Encoded: true,
    body: Buffer.from(await response.arrayBuffer()).toString('base64'),
  };
}
