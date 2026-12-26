import { fromBinary } from '@bufbuild/protobuf';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PriceSnapshotSchema } from '../src/generated/apple_prices/v1/price_snapshot_pb.js';

export const snapshotFile = resolve('data/latest.binpb');
export const cacheDirectory = resolve('cache');

export async function readSnapshot() {
  const bytes = await readFile(snapshotFile).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return readFile(new URL('../data/price-snapshot.binpb', import.meta.url));
  });
  return fromBinary(PriceSnapshotSchema, bytes);
}
