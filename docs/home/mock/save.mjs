// Versioned save format over any storage with getItem/setItem (localStorage fits).
// Rule: never destroy data this version cannot fully understand.
import { CONTENT } from './content.mjs';
import { newHome, place, placementOf } from './home.mjs';

export const SAVE_KEY = 'tidekeepers.home';
export const BACKUP_KEY = 'tidekeepers.home.backup';
export const FORMAT = 'tidekeepers.home';
export const VERSION = 1;

export function serialize(home) {
  return JSON.stringify({
    format: FORMAT,
    version: VERSION,
    discoveries: home.discoveries,
    placements: home.placements,
  });
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Status: 'empty' | 'ok' | 'recovered' (some entries dropped) | 'corrupt'
 * | 'unsupported-version'. Always returns a usable home.
 */
export function parse(raw, content = CONTENT) {
  if (raw === null || raw === undefined) return { status: 'empty', home: newHome() };
  const corrupt = { status: 'corrupt', home: newHome() };
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return corrupt;
  }
  if (!isObject(data) || data.format !== FORMAT || !Number.isInteger(data.version)) {
    return corrupt;
  }
  if (data.version !== VERSION) return { status: 'unsupported-version', home: newHome() };
  if (!Array.isArray(data.discoveries) || !Array.isArray(data.placements)) return corrupt;

  // Unrecognised discovery ids are kept: they cost nothing and may be real progress.
  const discoveries = [...new Set(data.discoveries.filter((d) => typeof d === 'string'))];
  let dropped = discoveries.length !== data.discoveries.length;
  let home = { discoveries, placements: [] };

  for (const entry of data.placements) {
    const valid =
      isObject(entry) &&
      isObject(entry.anchor) &&
      entry.anchor.type === 'slot' &&
      !placementOf(home, entry.itemId); // place() would treat a duplicate as a move
    const result = valid ? place(home, entry.itemId, entry.anchor.slotId, content) : null;
    if (result?.ok) home = result.home;
    else dropped = true;
  }
  return { status: dropped ? 'recovered' : 'ok', home };
}

/** `writable` is false when saving could overwrite data that is not backed up. */
export function loadHome(storage, content = CONTENT) {
  let raw;
  try {
    raw = storage.getItem(SAVE_KEY);
  } catch {
    return { status: 'unavailable', home: newHome(), writable: false };
  }
  const result = parse(raw, content);
  if (result.status === 'unsupported-version') return { ...result, writable: false };
  if (result.status === 'corrupt' || result.status === 'recovered') {
    try {
      storage.setItem(BACKUP_KEY, raw);
    } catch {
      return { ...result, writable: false };
    }
  }
  return { ...result, writable: true };
}

export function saveHome(storage, home) {
  try {
    // Another tab running a newer build may have written since we loaded.
    if (parse(storage.getItem(SAVE_KEY)).status === 'unsupported-version') return false;
    storage.setItem(SAVE_KEY, serialize(home));
    return true;
  } catch {
    return false;
  }
}
