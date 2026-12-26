// A share link carries everything the share card shows: /iphone-18-pro/6.3in-256gb?me=NL&vs=CN&in=EUR&tax=before
import type { PriceSnapshot } from './generated/apple_prices/v1/price_snapshot_pb.js';
import { isKnownPlaceCode, placeCodeForCountryCode } from './places.ts';
import { canCompareWith, type Selection } from './price-comparison.ts';
import { territoryPrices } from './territory-prices.ts';

const displayCurrencyCodeUnlessChosen = 'USD';

// The currency a link asks for, which decides the snapshot to read the rest of the link with.
export function displayCurrencyCodeFromShareLink(link: URL): string {
  return (link.searchParams.get('in') || displayCurrencyCodeUnlessChosen).toUpperCase();
}

// The prices in one currency, asked for as a share link asks: nothing said means US dollars.
export function publicPricesPath(pathOfPrices: string, currencyCode: string): string {
  return currencyCode === displayCurrencyCodeUnlessChosen ? pathOfPrices : `${pathOfPrices}?${new URLSearchParams({ in: currencyCode })}`;
}

function query(selection: Selection): string {
  const parameters = new URLSearchParams();
  if (selection.visitorPlaceCode) parameters.set('me', selection.visitorPlaceCode);
  if (selection.comparedPlaceCode) parameters.set('vs', selection.comparedPlaceCode);
  if (selection.displayCurrencyCode !== displayCurrencyCodeUnlessChosen) parameters.set('in', selection.displayCurrencyCode);
  if (!selection.pricesIncludeTax) parameters.set('tax', 'before');
  return parameters.size ? `?${parameters}` : '';
}

export function shareLinkPath(selection: Selection): string {
  return `/${selection.productId}/${selection.configurationId}${query(selection)}`;
}

// The card in the shape of a link's preview.
export function shareCardPath(selection: Selection): string {
  return `/share-card/${selection.productId}/${selection.configurationId}.png${query(selection)}`;
}

// The card in the shape of a picture attached to a post.
export function postPicturePath(selection: Selection): string {
  return `/post-picture/${selection.productId}/${selection.configurationId}.png${query(selection)}`;
}

// Reads a share link, or a share card's address. Anything the snapshot does not know falls back to the first product, its base model and no place; the currency is the snapshot's.
export function selectionFromShareLink(snapshot: PriceSnapshot, link: URL): Selection {
  const [productId, configurationId] = link.pathname.replace(/^\/(share-card|post-picture)/, '').replace(/\.png$/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const product = snapshot.products.find(candidate => candidate.productId === productId) ?? snapshot.products[0];
  const configuration = product.configurations.find(candidate => candidate.configurationId === configurationId) ?? product.configurations[0];
  const placeCodeIn = (parameter: string) => {
    const placeCode = placeCodeForCountryCode((link.searchParams.get(parameter) ?? '').toUpperCase());
    return isKnownPlaceCode(snapshot, placeCode) ? placeCode : null;
  };
  const visitorPlaceCode = placeCodeIn('me'), comparedPlaceCode = placeCodeIn('vs');
  const pricesIncludeTax = link.searchParams.get('tax') !== 'before';
  const prices = territoryPrices(snapshot, product.productId, configuration.configurationId, pricesIncludeTax);
  return {
    productId: product.productId,
    configurationId: configuration.configurationId,
    visitorPlaceCode,
    comparedPlaceCode: comparedPlaceCode && canCompareWith(snapshot, product, prices, visitorPlaceCode, comparedPlaceCode) ? comparedPlaceCode : null,
    displayCurrencyCode: snapshot.displayCurrencyCode,
    pricesIncludeTax,
  };
}

export function isShareLinkPath(snapshot: PriceSnapshot, pathname: string): boolean {
  const [productId, configurationId, ...rest] = pathname.split('/').filter(Boolean);
  const product = snapshot.products.find(candidate => candidate.productId === productId);
  return !rest.length && !!product?.configurations.some(candidate => candidate.configurationId === configurationId);
}
