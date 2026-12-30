# Proposed UI states and wording

Keep the screen clear: one small prompt at home, nothing while exploring. Wording
lives in [mock/messages.mjs](mock/messages.mjs).

## States

| State | On screen | Ways out |
| --- | --- | --- |
| Exploring | Nothing | Walk home |
| At home | "Decorate" prompt | Choose an item |
| Choosing | Available items only (at most two); placed ones marked "Placed" | Pick one, or Close |
| Previewing, valid | Translucent item at the slot; **Confirm**, **Cancel**, and **Put away** if already placed | Any of those |
| Previewing, invalid | Same preview, tinted, with a cross icon and one line of text; Confirm disabled | Aim elsewhere, or Cancel |
| Placed | The item itself, with a brief settle effect | Back to At home |
| Discovery | Short note that fades without blocking movement | Automatic |

Locked items are not listed, so there is no checklist or greyed-out teaser.
Validity never relies on colour alone. Every action must work from the keyboard,
and Escape cancels.

## Follow-camera acceptance

Run each check in the integrated build with the follow camera at a **narrow
laptop window, 800 × 720**, and a **wide laptop window, 1280 × 720** CSS
pixels. Start with an empty home and unlock the lantern
before checking the occupied spot. Use the keyboard through the whole flow and
verify that Confirm, Cancel, Put away and Close are visible and reachable by
keyboard at both sizes.

In the integrated build, drag with a mouse or trackpad to look and scroll with
two fingers on the trackpad to zoom. The public Follow harness uses WASD or the
arrow keys to move and Space to jump or climb. Use the keyboard for the
decorating checks below.

1. **Choose a spot behind the player.** Start placing the bench with the avatar
   between the camera and the intended spot. Approach from both sides of the
   doorway and adjust the view with normal movement inside the home area. The
   player can see the spot and its surface clearly with the preview still open.
   Once the player stops aiming, camera settling leaves the chosen spot in place.
2. **Check ground contact and attachment.** Aim the bench at each valid ground
   spot. Check from two angles before and after Confirm. The feet meet the
   surface without floating or sinking, and the placed bench matches the
   preview. Check the lantern's base on the ground and its hanger on the hook
   under the eave.
3. **Read valid and blocked feedback.** Aim the bench at a free ground spot,
   then at the eave hook. Place the bench and aim the lantern at the occupied
   ground spot. A valid preview enables Confirm. A blocked preview shows a
   cross and a readable reason specific to the failure, and disables Confirm.
   Both states are distinguishable without colour. The reason and Confirm state
   stay readable as the avatar crosses the sightline. Aiming back at a free
   ground spot enables Confirm again.
4. **Rotate and move a placed decoration.** Select the placed bench. The preview
   starts at its saved spot and facing. Rotate it about the vertical axis and
   aim at the other ground spot. The front stays identifiable as the camera
   follows and the feet still meet the surface. The saved spot and facing
   persist until Confirm. Confirm and reload. Exactly one bench appears at the
   new spot with the confirmed facing.
5. **Cancel or return to decorating.** Cancel a first placement and a move using
   the visible Cancel control, then repeat with Escape, including from a blocked
   preview. Cancel returns to the chooser. Close returns focus to the home
   prompt. Leave the home area during a move and return. The preview is gone,
   the original spot and facing are intact, and the prompt can start a new
   placement. Feedback and controls fit on screen and leave the chosen spot
   visible once the player has it in view.

### Verification

The slot mock tests cover legal and blocked targets, rejection of invalid
confirmation, the presence of error wording, a confirmed move across reload,
and preservation of the old spot on cancel or reload during a move. Run
`node --test docs/home/mock/*.test.mjs` from the repository root.

The camera checks above are pending integrated play. The mock stores slot IDs
and has no facing, rendering, viewport or input handling. Record the exact
integrated commit and browser, and mark each check pass or fail at each size.
For a failure, record the view size, the spot, the action and what appeared.

## Feedback

| Situation | Wording |
| --- | --- |
| Discovery | "You found an old glass float. A lantern for home." |
| `occupied` | "Something is already here. Move it first, or pick another spot." |
| `wrong-surface` | "It won't sit right there. Try another spot." |
| `unknown-slot` | "That can't go there." |
| `locked` (normally unreachable) | "You haven't found this one yet." |
| `unknown-item` (normally unreachable) | "That decoration isn't available." |
| `no-slot` | "Choose a spot first." |

## Save problems

Shown once, dismissible, never blocking play.

| Situation | Wording |
| --- | --- |
| `recovered` | "Some decorations couldn't be restored. They're ready to place again." |
| `corrupt` | "Your saved home couldn't be read, so you're starting fresh. A copy of the old save was kept." |
| Backup failed | "Your saved home couldn't be fully read. It has been left untouched, and changes made now won't be saved." |
| `unsupported-version` | "This home was saved by a different version of Tidekeepers. It has been left untouched, and changes made now won’t be saved." |
| `unavailable` | "Saving isn't available in this browser. Changes will be lost when you leave." |
| A write fails | "That change couldn't be saved. It may be gone after a reload." |
