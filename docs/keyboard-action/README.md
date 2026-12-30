# Laptop action controls

These bindings apply to scenes that wire the keyboard action module to
search and decorating. See the [Run it section](../../README.md#run-it)
for the public Follow demo controls.

## World actions

Walk with **WASD** and face a target within reach. **E** triggers the action shown
by the **E Search** or **E Decorate** prompt. The arrow keys look around during
play, and **Space** jumps or climbs.

## Decorating

- Use **Tab** and **Enter** to choose an item.
- Use **WASD** or the arrow keys to move the preview between spots relative to
  the camera.
- The **Spot** selector uses native keyboard controls. From that selector,
  **Tab** to the preview controls before pressing **E**, **R**, or **X**.
- Press **R** to rotate, **E** to place, or **X** to put away the selected placed item.
- **Escape** cancels a preview, closes Decorate, or opens the pause menu,
  depending on the current screen.

When you enter from the world, closing Decorate or resuming returns focus to
the game so **Space** is ready for jumping. When you enter through a launcher
button, focus returns to that button.

## Target selection

The [keyboard action module](../../src/keyboard-action.ts) uses the avatar's
facing and the target's distance to select the prompt and action. Equal
distances resolve by target ID. Slot navigation can show an invalid spot and
its placement reason. The placement validator decides whether placement can be
confirmed. Shortcuts act once per physical press and preserve text entry and
native widget activation.
