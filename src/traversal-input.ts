export function isGameplayAction(event: Pick<KeyboardEvent,
  'code' | 'defaultPrevented' | 'ctrlKey' | 'metaKey' | 'altKey' | 'isComposing' | 'target'>) {
  if (event.code !== 'Space' || event.defaultPrevented || event.ctrlKey || event.metaKey
    || event.altKey || event.isComposing) return false;
  const target = event.target as Element | null;
  return !target?.closest?.(
    'button, input, textarea, select, a[href], summary, dialog, [role="button"], [contenteditable]:not([contenteditable="false"])',
  );
}
