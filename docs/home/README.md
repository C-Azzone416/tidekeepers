# Home placement and persistence (issue #4)

Design and mock only. The home placement flow is designed for the follow camera.

- This file: the loop, placement rules, walkthrough, acceptance scenarios.
- [contract.md](contract.md): item, slot, placement and save data.
- [ui.md](ui.md): UI states, error wording and follow-camera acceptance.
- [mock/](mock/): isolated, zero-dependency ES modules with tests.

Run the tests from the repository root:

```sh
node --test docs/home/mock/*.test.mjs
```

## The loop

1. **At home, straight away:** the Driftwood bench is ready to place.
2. **Wander (optional):** find the Old Glass Float at Keeper’s Nook.
3. **Return when you like:** place the Sea-glass Lantern under the eave or beside
   the door.
4. **Change your mind:** move either decoration, put it away, or cancel.
5. **Reload:** the home is as you last confirmed it.

The visible change: the bare porch gains a bench, then a lantern that casts a
soft green-blue light. The light and models are art-direction work (#2).

Finding the float immediately unlocks the Sea-glass Lantern and saves the
discovery. The player carries no item. The world reports `glass-float` when
the player finds it, and the lantern is ready to place when they return home.

## Initial rules

| Topic | Rule |
| --- | --- |
| What can be customised | Two decorations in three spots by the door. |
| Where | Named mock slots. Each takes one item and has a surface: `ground` or `hanging`. |
| Snapping | Aiming at a slot snaps the preview to it. There is no free placement yet. |
| Overlap | A slot holds one item. No swapping or stacking. |
| Bounds | Only listed slots exist, so nothing can be placed away from home. |
| Quantity | One of each item. Placing a placed item moves it. |
| Commit | Nothing changes or saves until Confirm. |
| Cancel | Restores the previous state. Leaving the home area cancels. |
| Reversibility | Any placement can be moved or put away. Nothing is consumed or lost. |
| Saving | Automatic after each confirm, put away and discovery. No save button. |

Out of scope: economy, resources, crafting, inventory screens, catalogues, combat.

## First-session walkthrough

| Player does | Game shows | Call in the mock |
| --- | --- | --- |
| Starts at the cottage | A quiet "Decorate" prompt near the door | `createSession(storage)` |
| Chooses the bench, aims left of the door | Preview of the bench in place | `begin`, `aim` |
| Confirms | The bench is there | `confirm` |
| Wanders in any direction | Nothing: no markers or checklist | |
| Finds the glass float | "You found an old glass float. A lantern for home." | `discover('glass-float')` |
| Returns, hangs the lantern | A lit lantern under the eave | `begin`, `aim`, `confirm` |
| Moves the bench | Bench previews at the new spot; old spot kept until confirm | `begin`, `aim`, `confirm` |
| Reloads | Both where they were left | `createSession(storage)` |

A player who never finds the float still has a complete, working home.

## Acceptance scenarios

| # | Scenario | Expected | Test file |
| --- | --- | --- | --- |
| 1 | New player places the bench before exploring | Allowed and saved | `placement`, `session` |
| 2 | Lantern chosen before the discovery | `locked`, nothing changes | `placement`, `session` |
| 3 | Discovery reported twice | Unlocks once | `placement` |
| 4 | Bench aimed at the hanging hook, or an unknown spot | Rejected; preview stays open | `placement`, `session` |
| 5 | Lantern aimed at the bench's slot | `occupied`; bench untouched | `placement` |
| 6 | First placement cancelled | Nothing placed or saved | `session` |
| 7 | Move cancelled, or reload during a move | Old spot kept | `session` |
| 8 | Place, move, reload | New spot kept | `session` |
| 9 | Discover, then reload before placing | Still unlocked | `session` |
| 10 | Put away, then reload | Stays put away | `session` |
| 11 | Saved data is not readable as a v1 save | Fresh home; original backed up | `save` |
| 12 | Save has an unknown version | Left untouched; saving off | `save` |
| 13 | Some saved entries are invalid or overlap | Good ones kept; original backed up | `save` |
| 14 | Storage blocked or full | Play continues; player is told | `save`, `session` |

## Room for creatures (not implemented)

Habitats could later attach to discoveries and placed items, for example a
lantern that draws something ashore at dusk. Items have stable ids and placements
have a typed anchor, so this can be added with a new save version. No creature
fields, AI or taming exist now.

## Open points for integration (#5)

- Replace mock slots, or keep them as snap points, once #3 settles the world
  contract. See [contract.md](contract.md#moving-to-world-coordinates).
- This contract and mock cover slots and saves only. They do not define how the
  player picks an item and aims in the engine, or when the player counts as
  being at home. Those are engine (#5) integration details.

## Limits of the mock

- No rendering and no browser run. Tests use an in-memory stand-in for
  `localStorage`.
- With two tabs open on the same version, the last save wins.
- One backup is kept; a later damaged save replaces it. Restoring it is manual.
