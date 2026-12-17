import { describe, expect, it } from 'vitest';
import { restDays } from './packaging';

describe('restDays', () => {
  it('is the days between roasting and packing', () => {
    expect(restDays('2026-11-20', '2026-12-05')).toBe(15);
    expect(restDays('2026-12-01', '2026-12-05')).toBe(4);
    expect(restDays('2026-02-27', '2026-03-02')).toBe(3);
  });
});
