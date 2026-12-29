# Prototype world contract

- One scene unit equals one metre. X increases east, Z increases south, and
  Y increases up. Horizontal input is world-relative. Up/W moves toward −Z.
  Positive Y rotation is in radians and turns +Z toward +X.
- Positions store the ground-contact point `{ x, z }`. Sample
  `groundHeight(x, z)` for Y. The 1 m grid uses the same northeast–southwest
  triangle split for movement, camera clearance, and rendering.
- Playable land ends at the cliff crests at X or Z = ±10 m. The visible
  terrain drops beyond the crest to the sea at Y = 0. The avatar is 1.7 m
  tall with a 0.6 m square footprint. Its centre starts at (0, 4) and
  stays within X and Z = ±9.7 m so its footprint stays inside the crest.
- The avatar walks at 4 m/s with normalized diagonals. The simulation caps
  frame time at 50 ms. Sweeping X then Z against the terrain limit and solid
  box footprints allows sliding. Props block movement at any height.
  Their fade only changes rendering.
- Future placed items use stable string IDs, X and Z in metres, and Y-axis
  rotation in radians. Derive Y from terrain when placing or loading an item.
  Keep the placement footprint and occluder bounds in the same coordinates.
