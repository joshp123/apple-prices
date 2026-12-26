// The public prices: the private snapshot with every price converted to US dollars and one display currency, and without the exchange rates.
import { clone, create } from '@bufbuild/protobuf';
import { ConvertedAmountSchema, PriceSnapshotSchema, type PriceSnapshot } from './generated/apple_prices/v1/price_snapshot_pb.js';

// A currency with no exchange rate gives US dollars.
export function publicPriceSnapshot(privateSnapshot: PriceSnapshot, currencyCode: string): PriceSnapshot {
  const publicSnapshot = clone(PriceSnapshotSchema, privateSnapshot);
  const unitsPerUsDollar = new Map(privateSnapshot.exchangeRates!.rates.map(rate => [rate.currencyCode, rate.unitsPerUsDollar]));
  const displayCurrencyCode = unitsPerUsDollar.has(currencyCode) ? currencyCode : 'USD';
  const currencyCodeOfStore = new Map(publicSnapshot.appleStores.map(store => [store.appleStoreId, store.currencyCode]));
  const storeIdOfRegion = new Map(publicSnapshot.salesTaxRegions.map(region => [region.regionCode, region.appleStoreId]));

  const convert = (amountInHundredths: bigint, fromCurrencyCode: string, toCurrencyCode: string): bigint => {
    if (fromCurrencyCode === toCurrencyCode) return amountInHundredths;
    const fromRate = unitsPerUsDollar.get(fromCurrencyCode), toRate = unitsPerUsDollar.get(toCurrencyCode);
    if (!fromRate || !toRate) throw new Error(`No exchange rate from ${fromCurrencyCode} to ${toCurrencyCode}`);
    return BigInt(Math.round(Number(amountInHundredths) / fromRate * toRate));
  };
  const converted = (amountInHundredths: bigint, fromCurrencyCode: string) => create(ConvertedAmountSchema, {
    usDollarsInHundredths: convert(amountInHundredths, fromCurrencyCode, 'USD'),
    displayCurrencyInHundredths: convert(amountInHundredths, fromCurrencyCode, displayCurrencyCode),
  });

  for (const store of publicSnapshot.appleStores) for (const shelfPrice of store.shelfPrices) shelfPrice.convertedPrice = converted(shelfPrice.priceInHundredths, store.currencyCode);
  for (const fee of publicSnapshot.recyclingFees) {
    const feeCurrencyCode = currencyCodeOfStore.get(storeIdOfRegion.get(fee.regionCode)!)!;
    for (const amount of fee.amounts) amount.convertedFee = converted(amount.feeInHundredths, feeCurrencyCode);
  }
  publicSnapshot.displayCurrencyCode = displayCurrencyCode;
  publicSnapshot.availableDisplayCurrencyCodes = [...unitsPerUsDollar.keys()];
  publicSnapshot.exchangeRates!.rates = [];
  return publicSnapshot;
}
