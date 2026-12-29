# Interactions and unlocks

## Interactable

The first region keeps this list very short.

| Thing | Where | What you can do | Effect |
|---|---|---|---|
| Driftwood Bench (`driftwood-bench`) | Decorate at the home plot | Place from the start and reposition later | Home changes before any exploring |
| Old Glass Float (`glass-float`) | Keeper's Nook | Interact once to discover it | Immediately unlocks the Sea-glass Lantern (`seaglass-lantern`) and saves the discovery |
| Placed decorations | Home plot | Select and reposition | Saved, and still there on return |

Placement controls, snapping, bounds and saving are defined by the home-building design ([issue #4](https://github.com/C-Azzone416/tidekeepers/issues/4), `docs/home/`). This folder only says where things are and what finding them means.

## Decorative

Everything else: driftwood, shells, the pools and their creatures, the wrecked boat, flowers, the Beck and stepping stones, pebbles, timber, Watch Rock, jetty and cottage exterior. These can block movement or be walked through, but cannot be collected or used.

Water and ground that look shallow or open are walkable. The Beck can be crossed anywhere; the stepping stones are there for charm.

## Telling them apart

- Only interactable things get the "you can use this" cue, and only when you are close.
- The cue must not rely on colour or sound alone.
- Give the Old Glass Float a distinct appearance so decorative objects do not look collectible.

## Discoveries and building options

| Discovery | Required? | Building option unlocked | In first playtest? |
|---|---|---|---|
| None | n/a | Driftwood Bench (`driftwood-bench`), available through Decorate from the start | Yes |
| Old Glass Float (`glass-float`), Keeper's Nook | No | Sea-glass Lantern (`seaglass-lantern`), available through Decorate immediately after discovery | Yes |

The unlock is saved at discovery, and the player returns home empty-handed.

Rules for any later discovery: it is optional, it is found by looking rather than by being told, it adds an option without taking one away, and it never gates walking or the ability to decorate.
