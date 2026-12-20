export function calculateDiscount(price: number, percentage: number): number {
  if (price < 0 || percentage < 0) {
    throw new Error('Price and percentage must be non-negative');
  }
  if (percentage > 100) {
    return 0;
  }
  return price - (price * percentage) / 100;
}
