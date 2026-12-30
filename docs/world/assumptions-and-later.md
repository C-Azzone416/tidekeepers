# Assumptions and later ideas

## Assumptions

To be confirmed or changed by the lane that owns each one.

| Assumption | Owner |
|---|---|
| Coordinates, collision shapes and entity definitions come from the shared world contract; none are set here | #3 |
| Time of day and weather are fixed for the first playtest | Art (#2) |
| Laptop keyboard first, with trackpad or mouse for the camera; nothing in the layout needs precise or timed movement | #3 |

## Agreed with Home (#4)

- The Driftwood Bench (`driftwood-bench`) is available in Decorate at spawn.
- Finding the Old Glass Float (`glass-float`) at Keeper's Nook immediately saves the discovery and unlocks the Sea-glass Lantern (`seaglass-lantern`). The player returns home empty-handed.

## Follow-camera checks

The design uses a low follow camera behind the player. The plan assumes the doorway has clear views toward Long Sand and the meadow opening, the Spur blocks ground-level views into the Nook from home and the beach, and Watch Rock has a view into the cove across the bay. Terrain heights, camera offset and field of view, and foreground occluders still need to be checked together.

In the first integrated build on the host, use the default follow camera and verify these views from player height:

- At spawn, turn west and east in place. Check Long Sand and the tide-pool rocks to the west, then the meadow opening and Watch Rock's outline to the east. Walk back from both sides and check the cottage roof and jetty as return cues.
- From the doorway and Long Sand, check that the Spur hides the Nook. At the Glass Pools, check that the cave opening and its daylight are visible on approach and through the turn. From Watch Rock, check that the inlet is visible across the bay.
- Approach the Bluff, headlands, east rockfall, Watch Rock lip, Spur and deep-water edge. Check that their visible cues precede the walkable boundary and remain readable as the camera turns.

## Later ideas

None of these are needed for the first playtest.

- **Offshore islands**, visible from Watch Rock as a far-off reason to return.
- **Swimming and diving** to open the water boundary and add underwater finds.
- **Tides** that reveal pools, ledges or a second way into the Nook. Should never strand the player.
- **Creature habitat**: pools, meadow and cove could each suit different creatures, attracted by what is placed at home. Creatures come later than home and discovery; no combat.
- **More coast**: the East Head rockfall could be cleared, or a gully could open in the Bluff, to continue the same world without a loading screen or level change.
- **More discoveries**: something from the Beck, the wreck or the pools, each adding one home option.
