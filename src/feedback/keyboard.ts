// Keep text-entry defaults while insulating the host's bubbling input listeners.
export function isolateFeedbackKeys(dialog: EventTarget) {
  for (const type of ['keydown', 'keyup', 'keypress']) {
    dialog.addEventListener(type, (event) => event.stopPropagation());
  }
}
