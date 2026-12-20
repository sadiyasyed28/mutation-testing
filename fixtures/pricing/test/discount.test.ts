import { describe, expect, it } from 'vitest';
import { calculateDiscount } from '../src/discount.js';

describe('calculateDiscount', () => {
  it('applies a standard percentage discount', () => {
    expect(calculateDiscount(100, 20)).toBe(80);
  });

  it('throws on negative price', () => {
    expect(() => calculateDiscount(-10, 10)).toThrow();
  });

  it('returns 0 when percentage exceeds 100', () => {
    expect(calculateDiscount(100, 150)).toBe(0);
  });
});
