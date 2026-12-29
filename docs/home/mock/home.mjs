// Pure placement rules. Every function returns new data and never mutates its input.
import { CONTENT } from './content.mjs';

export function newHome() {
  return { discoveries: [], placements: [] };
}

const findItem = (content, id) => content.items.find((item) => item.id === id);
const findSlot = (content, id) => content.slots.find((slot) => slot.id === id);

export const placementOf = (home, itemId) =>
  home.placements.find((p) => p.itemId === itemId);

export const occupantOf = (home, slotId) =>
  home.placements.find((p) => p.anchor.slotId === slotId);

export function isUnlocked(home, itemId, content = CONTENT) {
  const item = findItem(content, itemId);
  if (!item) return false;
  return item.unlockedBy === null || home.discoveries.includes(item.unlockedBy);
}

export const availableItems = (home, content = CONTENT) =>
  content.items.filter((item) => isUnlocked(home, item.id, content));

/** May `itemId` be placed at (or moved to) `slotId`? */
export function checkPlacement(home, itemId, slotId, content = CONTENT) {
  const item = findItem(content, itemId);
  if (!item) return { ok: false, code: 'unknown-item' };
  if (!isUnlocked(home, itemId, content)) return { ok: false, code: 'locked' };
  const slot = findSlot(content, slotId);
  if (!slot) return { ok: false, code: 'unknown-slot' };
  if (!item.fits.includes(slot.surface)) return { ok: false, code: 'wrong-surface' };
  const occupant = occupantOf(home, slotId);
  if (occupant && occupant.itemId !== itemId) {
    return { ok: false, code: 'occupied', occupiedBy: occupant.itemId };
  }
  return { ok: true };
}

/** Places the item, or moves it if it is already placed. There is one of each item. */
export function place(home, itemId, slotId, content = CONTENT) {
  const check = checkPlacement(home, itemId, slotId, content);
  if (!check.ok) return { ...check, home };
  const others = home.placements.filter((p) => p.itemId !== itemId);
  const placement = { itemId, anchor: { type: 'slot', slotId } };
  return { ok: true, home: { ...home, placements: [...others, placement] } };
}

export function putAway(home, itemId) {
  if (!placementOf(home, itemId)) return { ok: false, code: 'not-placed', home };
  const placements = home.placements.filter((p) => p.itemId !== itemId);
  return { ok: true, home: { ...home, placements } };
}

/** Idempotent. `unlocked` lists only the items this call newly made available. */
export function discover(home, discoveryId, content = CONTENT) {
  if (!content.discoveries.some((d) => d.id === discoveryId)) {
    return { ok: false, code: 'unknown-discovery', home, unlocked: [] };
  }
  if (home.discoveries.includes(discoveryId)) return { ok: true, home, unlocked: [] };
  const next = { ...home, discoveries: [...home.discoveries, discoveryId] };
  const unlocked = content.items
    .filter((item) => item.unlockedBy === discoveryId)
    .map((item) => item.id);
  return { ok: true, home: next, unlocked };
}
