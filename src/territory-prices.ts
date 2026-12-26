import { PriceSourceKind, TaxBase, type ConsumptionTax, type PriceSnapshot, type Product, type RecyclingFeeAmount, type SalesTaxRegion, type ShelfPrice, type TaxOnSale } from './generated/apple_prices/v1/price_snapshot_pb.js';

// A territory is a country Apple prices, or a US state or Canadian province, where Apple adds tax at checkout. Its amount is what you pay
// to take the product home, or, before tax, that less the consumption tax in a shelf price or the sales tax added at checkout.
export type TerritoryPrice = {
  territoryCode: string;
  territoryName: string;
  currencyCode: string;
  priceSourceKind: PriceSourceKind;
  shelfPrice: number;
  shelfPriceIncludesSalesTax: boolean;
  additionalSalesTaxPercent: number;
  salesTaxRegion?: SalesTaxRegion;
  recyclingFee: number;
  recyclingFeeName: string;
  includesTax: boolean;
  // The taxes taken out of a shelf price that includes them, for a price before tax; empty where there are none, as in Hong Kong.
  taxesTakenOut: TaxOnSale[];
  // In the currency of Apple's store there, in US dollars, and in the currency the page shows.
  amount: number;
  amountInUsDollars: number;
  amountInDisplayCurrency: number;
  applePageUrl: string;
};

const countryNames = new Intl.DisplayNames(['en-GB'], { type: 'region' });
const everydayCountryNames: Record<string, string> = { HK: 'Hong Kong', MO: 'Macau', TR: 'Turkey', PS: 'Palestine' };

export function countryName(countryCode: string): string {
  return everydayCountryNames[countryCode] ?? countryNames.of(countryCode) ?? countryCode;
}

const fromHundredths = (hundredths: bigint) => Number(hundredths) / 100;
const roundToCents = (amount: number) => Math.round(amount * 100) / 100;

// Taxes and fees fall on a price the same way in every currency, so each currency's amount comes from Apple's price in that currency.
function amountsInEachCurrency(shelfPrice: ShelfPrice, fee: RecyclingFeeAmount | undefined, amountToPay: (shelfPrice: number, recyclingFee: number) => number) {
  const inOneCurrency = (price: bigint, feeAmount: bigint | undefined) => roundToCents(amountToPay(fromHundredths(price), fromHundredths(feeAmount ?? 0n)));
  return {
    amount: inOneCurrency(shelfPrice.priceInHundredths, fee?.feeInHundredths),
    amountInUsDollars: inOneCurrency(shelfPrice.convertedPrice!.usDollarsInHundredths, fee?.convertedFee!.usDollarsInHundredths),
    amountInDisplayCurrency: inOneCurrency(shelfPrice.convertedPrice!.displayCurrencyInHundredths, fee?.convertedFee!.displayCurrencyInHundredths),
  };
}

// Before tax, a territory whose taxes on this kind of product could not be confirmed has no price.
// California's recycling fee stays in a price before tax: it is a fee on the device, not a tax.
// The taxes on the sale of this product in a store whose shelf price includes them, or why they are not known.
export function taxesOnSale(tax: ConsumptionTax | undefined, product: Product): { taxes: TaxOnSale[] } | { whyNotKnown: string } {
  const row = tax?.productTaxes.find(candidate => candidate.productIds.includes(product.productId)) ?? tax?.productTaxes.find(candidate => candidate.categories.includes(product.category));
  if (row) return row.whyNotKnown ? { whyNotKnown: row.whyNotKnown } : { taxes: row.taxes };
  if (tax?.percent === undefined) return { whyNotKnown: tax?.whyNoSingleRate || 'its taxes could not be confirmed' };
  return { taxes: tax.percent ? [{ name: tax.taxName, percent: tax.percent, base: TaxBase.ADDED } as TaxOnSale] : [] };
}

// A price less its taxes: those added on top come off in turn, then the shares of the price, then the share of what is left.
function priceBeforeTaxes(price: number, taxes: TaxOnSale[]): number {
  const rate = (base: TaxBase) => taxes.filter(tax => tax.base === base).map(tax => tax.percent / 100);
  const added = rate(TaxBase.ADDED).reduce((product, each) => product * (1 + each), 1);
  const shareOfPrice = rate(TaxBase.SHARE_OF_PRICE).reduce((sum, each) => sum + each, 0), shareOfRevenue = rate(TaxBase.SHARE_OF_REVENUE).reduce((sum, each) => sum + each, 0);
  return (price / added - price * shareOfPrice) * (1 - shareOfRevenue);
}

// Takes the public snapshot, whose prices are already converted.
export function territoryPrices(snapshot: PriceSnapshot, productId: string, configurationId: string, includesTax = true): TerritoryPrice[] {
  const prices: TerritoryPrice[] = [], product = snapshot.products.find(candidate => candidate.productId === productId)!;
  for (const store of snapshot.appleStores) {
    const shelfPriceEntry = store.shelfPrices.find(price => price.productId === productId && price.configurationId === configurationId);
    if (!shelfPriceEntry) continue;
    const shelfPrice = fromHundredths(shelfPriceEntry.priceInHundredths);
    const common = { currencyCode: store.currencyCode, priceSourceKind: store.priceSourceKind, shelfPrice, shelfPriceIncludesSalesTax: store.shelfPriceIncludesSalesTax, applePageUrl: shelfPriceEntry.sourcePageUrl, includesTax };
    const regions = snapshot.salesTaxRegions.filter(region => region.appleStoreId === store.appleStoreId);
    if (store.shelfPriceIncludesSalesTax || !regions.length) {
      const taxes = includesTax || !store.shelfPriceIncludesSalesTax ? { taxes: [] } : taxesOnSale(store.consumptionTax, product);
      if (!('taxes' in taxes)) continue;
      prices.push({
        ...common, territoryCode: store.countryCode, territoryName: countryName(store.countryCode), additionalSalesTaxPercent: 0, recyclingFee: 0, recyclingFeeName: '',
        taxesTakenOut: taxes.taxes, ...amountsInEachCurrency(shelfPriceEntry, undefined, price => priceBeforeTaxes(price, taxes.taxes)),
      });
      continue;
    }
    for (const region of regions) {
      const fee = snapshot.recyclingFees.find(fee => fee.regionCode === region.regionCode);
      const feeAmount = fee?.amounts.find(amount => amount.productId === productId && amount.configurationId === configurationId);
      const recyclingFee = feeAmount ? fromHundredths(feeAmount.feeInHundredths) : 0;
      // Recycling fees are not taxed.
      const salesTaxPercent = includesTax ? region.salesTaxPercent : 0;
      prices.push({
        ...common, territoryCode: region.regionCode, territoryName: region.regionName, additionalSalesTaxPercent: salesTaxPercent, salesTaxRegion: region,
        recyclingFee, recyclingFeeName: recyclingFee ? fee!.feeName : '', taxesTakenOut: [],
        ...amountsInEachCurrency(shelfPriceEntry, feeAmount, (price, recyclingFee) => price * (1 + salesTaxPercent / 100) + recyclingFee),
      });
    }
  }
  return prices.sort((a, b) => a.amountInUsDollars - b.amountInUsDollars);
}

// Every territory sharing the lowest (or highest) price, since four US states have no sales tax and tie.
export function cheapestAndMostExpensive(prices: TerritoryPrice[]): { cheapest: TerritoryPrice[]; mostExpensive: TerritoryPrice[] } {
  const sameAs = (target: TerritoryPrice) => (price: TerritoryPrice) => Math.abs(price.amountInUsDollars - target.amountInUsDollars) < 0.005;
  return { cheapest: prices.filter(sameAs(prices[0])), mostExpensive: prices.filter(sameAs(prices[prices.length - 1])) };
}
