// Proposed player-facing wording. docs/home/ui.md explains when each appears.

export const PLACEMENT_MESSAGES = Object.freeze({
  locked: "You haven't found this one yet.",
  'unknown-item': "That decoration isn't available.",
  'unknown-slot': "That can't go there.",
  'wrong-surface': "It won't sit right there. Try another spot.",
  occupied: 'Something is already here. Move it first, or pick another spot.',
  'no-slot': 'Choose a spot first.',
});

export const LOAD_MESSAGES = Object.freeze({
  recovered: "Some decorations couldn't be restored. They're ready to place again.",
  corrupt: "Your saved home couldn't be read, so you're starting fresh. A copy of the old save was kept.",
  'unsupported-version':
    'This home was saved by a different version of Tidekeepers. It has been left untouched, and changes made now won’t be saved.',
  unavailable: "Saving isn't available in this browser. Changes will be lost when you leave.",
});

// Used instead of LOAD_MESSAGES.corrupt / .recovered when the backup copy failed.
export const BACKUP_FAILED_MESSAGE =
  "Your saved home couldn't be fully read. It has been left untouched, and changes made now won't be saved.";

export const SAVE_FAILED_MESSAGE = "That change couldn't be saved. It may be gone after a reload.";

export function loadMessage({ loadStatus, writable }) {
  if (!writable && (loadStatus === 'corrupt' || loadStatus === 'recovered')) {
    return BACKUP_FAILED_MESSAGE;
  }
  return LOAD_MESSAGES[loadStatus] ?? null;
}
