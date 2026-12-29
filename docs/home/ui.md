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
