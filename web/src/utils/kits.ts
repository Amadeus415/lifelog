import type { KitEntry, KitWeight } from '../types';

/** Same sums as the server, so the numbers move the moment you tap. */
export function weighKit(entries: KitEntry[]): KitWeight {
  const weight: KitWeight = { totalGrams: 0, basePackGrams: 0, wornGrams: 0, packedCount: 0, totalItemCount: entries.length };
  for (const entry of entries) {
    const grams = (entry.item.weightGrams ?? 0) * entry.quantity;
    weight.totalGrams += grams;
    if (entry.worn) weight.wornGrams += grams;
    else weight.basePackGrams += grams;
    if (entry.packed) weight.packedCount += 1;
  }
  return weight;
}
