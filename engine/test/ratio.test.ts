import { describe, expect, it } from 'vitest';
import { exceedsRatio, RATIO_CHECK_MIN_BYTES } from '../src/package/verify';

describe('exceedsRatio (the receiver zip-bomb guard)', () => {
  const big = RATIO_CHECK_MIN_BYTES + 1;

  it('flags a large entry that compresses more than the limit', () => {
    expect(exceedsRatio({ uncompressedSize: big, compressedSize: Math.floor(big / 300) }, 200)).toBe(true);
  });

  it('accepts a large entry at or under the limit', () => {
    expect(exceedsRatio({ uncompressedSize: 200 * 10_000, compressedSize: 10_000 }, 200)).toBe(false);
  });

  it('never flags an entry of 1 MiB or less, however well it compresses', () => {
    expect(exceedsRatio({ uncompressedSize: RATIO_CHECK_MIN_BYTES, compressedSize: 1 }, 200)).toBe(false);
  });

  it('never flags an entry with no compressed size', () => {
    expect(exceedsRatio({ uncompressedSize: big, compressedSize: 0 }, 200)).toBe(false);
  });
});
