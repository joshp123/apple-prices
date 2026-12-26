import { readSnapshot, snapshotFile } from './price-files.ts';
// Writes the consumption tax rates in tools/consumption-tax-rates.ts into the existing snapshot, without asking Apple for prices again.
// node tools/apply-consumption-tax-rates.ts
import { toBinary } from '@bufbuild/protobuf';
import { writeFile } from 'node:fs/promises';
import { PriceSnapshotSchema } from '../src/generated/apple_prices/v1/price_snapshot_pb.js';
import { consumptionTaxOf } from './consumption-tax-rates.ts';

const snapshot = await readSnapshot();
for (const store of snapshot.appleStores) store.consumptionTax = consumptionTaxOf(store.countryCode, store.shelfPriceIncludesSalesTax);
await writeFile(snapshotFile, toBinary(PriceSnapshotSchema, snapshot));
for (const store of snapshot.appleStores) console.log(store.countryCode, store.consumptionTax ? (store.consumptionTax.percent ?? `none: ${store.consumptionTax.whyNoSingleRate}`) : 'adds tax at checkout');
