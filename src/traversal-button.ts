export function bindTraversalButton(button: HTMLButtonElement, request: () => void) {
  const touches = new Set<number>();
  let lastRelease: PointerEvent | undefined;

  button.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'touch' || event.button !== 0) return;
    lastRelease = undefined;
    button.setPointerCapture(event.pointerId);
    touches.add(event.pointerId);
  });
  button.addEventListener('pointerup', (event) => {
    if (!touches.delete(event.pointerId)) return;
    lastRelease = event;
    const { left, right, top, bottom } = button.getBoundingClientRect();
    if (event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom) request();
  });
  button.addEventListener('pointercancel', (event) => touches.delete(event.pointerId));
  button.addEventListener('lostpointercapture', (event) => touches.delete(event.pointerId));

  button.addEventListener('click', (event) => {
    // A second touch can release while another finger still holds a direction.
    // Its pointer release supplies activation, including when click is absent.
    const pointerType = 'pointerType' in event ? event.pointerType : undefined;
    if (event.detail > 0 && pointerType === 'touch') return;
    if (event.detail > 0 && !pointerType && lastRelease
      && event.timeStamp >= lastRelease.timeStamp && event.timeStamp - lastRelease.timeStamp < 500
      && Math.abs(event.clientX - lastRelease.clientX) <= 2 && Math.abs(event.clientY - lastRelease.clientY) <= 2) {
      lastRelease = undefined;
      return;
    }
    request();
  });
  button.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.repeat) event.preventDefault();
  });
}
