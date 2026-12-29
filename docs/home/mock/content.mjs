// Mock content. Slot ids and positions stand in until #3 settles the world contract.
// Nothing here assumes an engine, a camera, pixels or world coordinates.

export const ITEMS = Object.freeze([
  Object.freeze({
    id: 'driftwood-bench',
    name: 'Driftwood bench',
    fits: Object.freeze(['ground']),
    unlockedBy: null, // starter: placeable before any exploration
  }),
  Object.freeze({
    id: 'seaglass-lantern',
    name: 'Sea-glass lantern',
    fits: Object.freeze(['ground', 'hanging']),
    unlockedBy: 'glass-float',
  }),
]);

export const SLOTS = Object.freeze([
  Object.freeze({ id: 'porch-left', name: 'Left of the door', surface: 'ground' }),
  Object.freeze({ id: 'porch-right', name: 'Right of the door', surface: 'ground' }),
  Object.freeze({ id: 'eave-hook', name: 'Hook under the eave', surface: 'hanging' }),
]);

export const DISCOVERIES = Object.freeze([
  Object.freeze({ id: 'glass-float', name: 'Old glass float' }),
]);

export const CONTENT = Object.freeze({ items: ITEMS, slots: SLOTS, discoveries: DISCOVERIES });
