import { describe, expect, it } from 'vitest';
import { whole } from './count';

describe('whole', () => {
  it('takes whole numbers typed as numbers or digits', () => {
    expect(whole(0, 'x')).toBe(0);
    expect(whole('12', 'x')).toBe(12);
    expect(whole(1_000_000, 'x')).toBe(1_000_000);
  });
  it('refuses anything else', () => {
    for (const v of ['', null, undefined, true, -1, 1.5, '1e3', ' ', 1e308, 1_000_001, 'abc']) expect(() => whole(v, 'x')).toThrow();
  });
});
