import type { ParlayBasketLeg } from '@/types';

export function americanToDecimal(odds: string): number {
  const num = parseInt(odds, 10);
  if (isNaN(num)) return 2.0;
  if (num > 0) return 1 + num / 100;
  return 1 + 100 / Math.abs(num);
}

export function decimalToAmerican(decimal: number): string {
  if (decimal >= 2.0) {
    return `+${Math.round((decimal - 1) * 100)}`;
  }
  return `-${Math.round(100 / (decimal - 1))}`;
}

export function calculateParlayOdds(legs: ParlayBasketLeg[]): string {
  if (legs.length === 0) return '';
  if (legs.length === 1) return legs[0].odds || 'Even';

  let decimalProduct = 1;
  let hasValidOdds = false;

  for (const leg of legs) {
    if (!leg.odds) continue;
    const decimal = americanToDecimal(leg.odds);
    decimalProduct *= decimal;
    hasValidOdds = true;
  }

  if (!hasValidOdds) return 'Even';

  return decimalToAmerican(decimalProduct);
}

export function calculateParlayPayout(legs: ParlayBasketLeg[], stake: number = 100): number {
  if (legs.length === 0) return stake;

  let decimalProduct = 1;
  for (const leg of legs) {
    if (!leg.odds) {
      decimalProduct *= 2.0;
    } else {
      decimalProduct *= americanToDecimal(leg.odds);
    }
  }

  return Math.round(stake * decimalProduct);
}
