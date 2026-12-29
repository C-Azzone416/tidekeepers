# Item, placement and save contract

Plain data, independent of any engine. Refer to items, slots and discoveries by
stable string id, never by asset path or scene object.

## Definitions (game content, not saved)

```js
// item: fits lists the surfaces it accepts; unlockedBy is null for starters
{ id: 'seaglass-lantern', name: 'Sea-glass lantern',
  fits: ['ground', 'hanging'], unlockedBy: 'glass-float' }

// slot (mock): a named spot at home
{ id: 'eave-hook', name: 'Hook under the eave', surface: 'hanging' }

// discovery: the world reports the id; how it is found is the world's business
{ id: 'glass-float', name: 'Old glass float' }
```

## Saved data, version 1

Storage key `tidekeepers.home`:

```json
{
  "format": "tidekeepers.home",
  "version": 1,
  "discoveries": ["glass-float"],
  "placements": [
    { "itemId": "driftwood-bench", "anchor": { "type": "slot", "slotId": "porch-right" } },
    { "itemId": "seaglass-lantern", "anchor": { "type": "slot", "slotId": "eave-hook" } }
  ]
}
```

Unlocks are derived from `discoveries`, so they are not stored separately.
Previews are never saved.

## Placement checks

Run in this order. The first failure is returned.

| Code | Meaning |
| --- | --- |
| `unknown-item` | No such item. |
| `locked` | Its discovery has not been made. |
| `unknown-slot` | No such slot. |
| `wrong-surface` | The item does not fit this surface. |
| `occupied` | Another item is there (`occupiedBy` names it). |

Invalid example: `driftwood-bench` at `eave-hook` gives `wrong-surface`.
Overlap example: with the bench at `porch-left`, placing `seaglass-lantern` at
`porch-left` gives `occupied`.

## Loading

| Status | When | Result | Saving |
| --- | --- | --- | --- |
| `empty` | No save | Fresh home | On |
| `ok` | Valid v1 | Restored | On |
| `recovered` | Some entries are unknown, locked, duplicated, overlapping or malformed | Valid entries restored; first one wins a conflict | On, after backup |
| `corrupt` | Not JSON, or not the v1 shape | Fresh home | On, after backup |
| `unsupported-version` | An integer `version` other than 1 | Fresh home, this visit only | Off; original untouched |
| `unavailable` | Storage cannot be read | Fresh home | Off |

The backup key is `tidekeepers.home.backup`. If the backup cannot be written,
saving is turned off so the original survives. A save also refuses to overwrite
an unknown version written since load.

Unrecognised discovery ids are kept. An item dropped because its slot no longer
exists simply becomes available to place again.

Any change to the saved shape takes a new `version` and a migration from the
older ones. No migrations exist yet.

## Mock API

`createSession(storage, content?)` in [mock/session.mjs](mock/session.mjs) is the
surface an engine would use: `available`, `begin`, `aim`, `confirm`, `cancel`,
`putAway`, `discover`, plus `home`, `preview`, `loadStatus` and `writable`.
`storage` is anything with `getItem` and `setItem`.

If a discovery's save fails, its unlock stays available for the current visit.
Repeating the discovery retries the pending home save when the session allows
writes, and reports `saved: false` until a write succeeds. Repeating a discovery
with an already saved home uses the session's last known save state without
reading or writing storage. If multiple tabs write the same save version, the
last successful write wins.

## Moving to world coordinates

#3 has provisionally proposed an item transform of `x` and `z` in metres (Y up)
and rotation about Y in radians, with ground height looked up from terrain and
not saved. This is **not implemented**. It would become a second anchor type:

```json
{ "type": "transform", "x": 2.5, "z": -1.0, "rotationY": 1.5708 }
```

That needs a new save version, footprint-based overlap and bounds checks, and a
migration that maps each v1 `slotId` to a transform. Hanging items need a height
from their attachment point, so keeping slots for them may be simplest.
