# First region: the home bay

A layout plan for the first explorable stretch of the Tidekeepers coast ([issue #1](https://github.com/C-Azzone416/tidekeepers/issues/1)). It is one continuous space, not a level: walk anywhere the ground allows, in any order. No quest list, markers, timers or combat.

- [First session walkthrough](first-session.md)
- [Interactions and unlocks](interactions.md)
- [Assumptions and later ideas](assumptions-and-later.md)

Place names are working names.

## The idea in three lines

- **Where to wander:** along the bay. West to sand, pools and a rocky headland; east through a meadow to a high rock with a view.
- **Why come home:** home is the one place you can change. What you find can give you another way to decorate it.
- **How to get back:** follow the water. The shore from anywhere leads to the boathouse.

## Map

![Layout plan of the home bay: cottage in the middle, a hidden cove behind a rock spur to the west, an overlook to the east, a bluff to the north and deep water to the south](map.svg)

The dotted lines show how people are likely to move. They are not tracks, and nothing like them appears in the world. All open ground between the Bluff and the water is walkable.

| # | Place | What is there | Why go | Pull from elsewhere |
|---|---|---|---|---|
| 1 | Boathouse Cottage and home plot | Start point, jetty, a clear plot and a Driftwood Bench available through Decorate | Make it yours | Roof and jetty are the bay's main landmark |
| 2 | Long Sand | Open beach, driftwood, shallows you can wade | The easiest first stroll | Seen from the doorstep |
| 3 | Glass Pools | Flat rock and tide pools under West Head | Look closely; small life and colour | Glints and rock shapes past the sand |
| 4 | Hush Cave | A short, dim passage through the Spur, lit from both ends | Curiosity: the Spur is otherwise a wall | Daylight at the far end, sound of water (with a visible cue too, such as ripple light) |
| 5 | Keeper's Nook | Hidden cove with a wrecked rowing boat and the Old Glass Float | The first discovery unlocks the Sea-glass Lantern for home | Screened from home and beach; glimpsed from Watch Rock |
| 6 | Thrift Meadow and the Beck | Grass, sea pinks, a shallow stream with stepping stones | A gentle, different mood; the way up east | Flowers and running water beside home |
| 7 | Shingle Shore | Pebbles and weathered timber under East Head | A second route east, at water level | The shore carries on past the Beck |
| 8 | Watch Rock | Grassy rise with a flat sitting rock | The whole bay at once, including home and a glimpse of the Nook | A distinct shape against the sky |

## Natural boundaries

Every edge reads as something you would not walk through, so no invisible wall or warning message is needed.

| Edge | Boundary | How it should read |
|---|---|---|
| North | The Bluff: steep rock with dense gorse at its foot | Clearly too high and too thorny |
| West | West Head: sheer rock running into the sea | A solid end to the beach and pools |
| East | East Head's outer cliff, with a rockfall closing the shingle | Visibly broken ground |
| South | Deep water | Wading slows as the water darkens, then stops gently. No damage or reset |
| Watch Rock edge | Low stone lip and gorse | You can look over but not fall |
| The Spur | Rock finger hiding the Nook | Passable only through Hush Cave |

There are no one-way drops: anywhere you can walk to, you can walk back from.

## Scale

Walking targets, so the engine lane can choose its own units:

| From home to | About |
|---|---|
| Glass Pools | 45 seconds |
| Keeper's Nook | 75 seconds |
| Watch Rock | 75 seconds |
| West Head to East Head, end to end | under 3 minutes |

The Nook should be hidden by shape, not by distance.

## Coverage of issue #1

| Asked for | Where |
|---|---|
| Cottage/boathouse, beach, cliffs, tide pools, walkable terrain, cave/hidden cove, boundaries | [Map](#map) and [Natural boundaries](#natural-boundaries) |
| Routes as possibilities | [Map](#map) |
| Walkthrough: two directions, one hidden discovery, a change to home | [First session](first-session.md) |
| Interactable vs decorative; what unlocks building options | [Interactions](interactions.md) |
| Assumptions and later ideas kept separate | [Assumptions and later ideas](assumptions-and-later.md) |
| Camera- and engine-neutral, no runtime code | Whole folder is documentation |
| A new player can say where to wander and why home matters | Designed for, **not yet tested**: see [playtest check](first-session.md#playtest-check) |
