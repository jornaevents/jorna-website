// Suggest vendors v2's results, worked out on the page (backend DECISIONS
// #73). The engine sends one pick and a few alternatives per slot; the client
// can swap a pick for an alternative, so the total and what's unpriced are
// recomputed here from what's on screen rather than read off the response.

import type { SuggestedPackage, SuggestedSlot } from "./types";

/** Slot → the service_id the client swapped in. A slot not here keeps its pick. */
export type Swaps = Record<string, string>;

/** What a slot shows: the swapped-in alternative, else the engine's pick. */
export function shownPackage(slot: SuggestedSlot, swaps: Swaps): SuggestedPackage | null {
  const id = swaps[slot.slot];
  return (id && slot.alternatives.find((o) => o.service_id === id)) || slot.pick;
}

/** The plan's total as shown, and the slots it leaves out for having no price yet. */
export function shownTotal(slots: SuggestedSlot[], swaps: Swaps): { totalCents: number; unpriced: string[] } {
  let totalCents = 0;
  const unpriced: string[] = [];
  for (const slot of slots) {
    const shown = shownPackage(slot, swaps);
    if (!shown) continue;
    if (shown.price_cents == null) unpriced.push(slot.slot);
    else totalCents += shown.price_cents;
  }
  return { totalCents, unpriced };
}

/** The other packages a slot could show. The engine's pick stays among them
 *  after a swap, so swapping back is one tap. */
export function choices(slot: SuggestedSlot, swaps: Swaps): SuggestedPackage[] {
  const shown = shownPackage(slot, swaps);
  return [slot.pick, ...slot.alternatives].filter(
    (o): o is SuggestedPackage => o != null && o.service_id !== shown?.service_id,
  );
}

export const dollarsFromCents = (cents: number) => `$${Math.round(cents / 100).toLocaleString()}`;
