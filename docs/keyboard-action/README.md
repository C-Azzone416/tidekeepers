# Laptop keyboard bindings

## Public Follow demo

Use **WASD** or the arrows to move and **Space** to jump or climb. The direction
buttons and Jump / climb button also accept pointer input. The [demo README](../../README.md#run-it)
describes the traversal course.

## World actions and button lists

The [keyboard action module](../../src/keyboard-action.ts) resolves an **E**
prompt by reach and avatar facing, with target ID breaking equal-distance
ties. Its placement shortcuts include **E** to confirm, **R** to rotate, and
**X** to put away. Directional slot navigation can inspect invalid spots so
the placement validator can show why a spot is unavailable.

The [choice navigation module](../../src/choice-navigation.ts) can bind a
panel's buttons by stable `data-nav-id`. On open, reset selection to the first
available button or supply the ID to restore. The active button receives focus
and the `is-active` class for visible styling. Disabled and hidden buttons are
skipped.

- **W**, **A**, **Up**, **Left**, and **Shift+Tab** move backward. **S**, **D**,
  **Down**, **Right**, and **Tab** move forward. Both directions wrap.
- **E** and **Enter** activate the highlighted button. Choice navigation can
  reserve **WASD** and arrows for spatial movement and **E** for a direct action.
- The scene supplies **Escape** behavior and decides when a modal owns input.
  Editable fields, browser modifiers, and native **Space** activation keep
  their normal behavior.

Observe each key press once and share that state across screens. A held key
can then open a list or choose a button without also activating the next screen.
