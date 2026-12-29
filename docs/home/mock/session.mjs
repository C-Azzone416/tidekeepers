// The interaction loop: choose -> preview -> confirm or cancel. Only confirmed
// changes are saved, so reloading during a preview restores the last placement.
import { CONTENT } from './content.mjs';
import * as rules from './home.mjs';
import { loadHome, saveHome } from './save.mjs';

export function createSession(storage, content = CONTENT) {
  const loaded = loadHome(storage, content);
  let home = loaded.home;
  let homeSaved = loaded.status === 'ok';
  let preview = null; // { itemId, slotId, check }

  function commit(next) {
    home = next;
    homeSaved = loaded.writable && saveHome(storage, home);
    return homeSaved;
  }

  const idle = { ok: false, code: 'no-preview' };

  return {
    loadStatus: loaded.status,
    writable: loaded.writable,
    get home() {
      return structuredClone(home);
    },
    get preview() {
      return structuredClone(preview);
    },
    available: () => rules.availableItems(home, content),

    /** Start placing an item, or moving it: a placed item starts at its own slot. */
    begin(itemId) {
      if (!content.items.some((i) => i.id === itemId)) return { ok: false, code: 'unknown-item' };
      if (!rules.isUnlocked(home, itemId, content)) return { ok: false, code: 'locked' };
      const slotId = rules.placementOf(home, itemId)?.anchor.slotId ?? null;
      preview = { itemId, slotId, check: slotId ? { ok: true } : null };
      return { ok: true };
    },

    aim(slotId) {
      if (!preview) return idle;
      const check = rules.checkPlacement(home, preview.itemId, slotId, content);
      preview = { ...preview, slotId, check };
      return check;
    },

    /** An invalid target keeps the preview open so the player can aim elsewhere. */
    confirm() {
      if (!preview) return idle;
      if (!preview.slotId) return { ok: false, code: 'no-slot' };
      const result = rules.place(home, preview.itemId, preview.slotId, content);
      if (!result.ok) return { ok: false, code: result.code };
      preview = null;
      return { ok: true, saved: commit(result.home) };
    },

    /** Also what leaving the home area should call. */
    cancel() {
      preview = null;
      return { ok: true };
    },

    putAway(itemId) {
      const result = rules.putAway(home, itemId);
      if (!result.ok) return { ok: false, code: result.code };
      preview = null;
      return { ok: true, saved: commit(result.home) };
    },

    discover(discoveryId) {
      const result = rules.discover(home, discoveryId, content);
      if (!result.ok) return { ok: false, code: result.code };
      if (result.home !== home || !homeSaved) commit(result.home);
      return { ok: true, unlocked: result.unlocked, saved: homeSaved };
    },
  };
}
