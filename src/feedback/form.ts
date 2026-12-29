import { isolateFeedbackKeys } from './keyboard.ts';
import { contexts, FeedbackSession, maxNotes } from './session.ts';
import type { Context, SessionOptions } from './session.ts';

interface FormOptions extends SessionOptions {
  menu: HTMLElement;
  isMenuOpen: () => boolean;
}

export function mountFeedback({ menu, isMenuOpen, ...options }: FormOptions) {
  const session = new FeedbackSession(options);
  const document = menu.ownerDocument;
  const launcher = document.createElement('button');
  launcher.type = 'button';
  launcher.textContent = 'Feedback';
  launcher.setAttribute('aria-haspopup', 'dialog');

  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-label', 'Feedback');
  dialog.className = 'tk-feedback';
  // Static markup. Player notes and transport status are assigned as text.
  dialog.innerHTML = `
    <form novalidate>
      <h2>Feedback</h2>
      <label>Notes
        <textarea rows="5" maxlength="${maxNotes}" required autofocus></textarea>
      </label>
      <p data-error role="alert"></p>
      <label>Report context
        <select>
          <option value="game">${contexts.game}</option>
          <option value="menu">${contexts.menu}</option>
        </select>
      </label>
      <div>
        <button type="button" data-capture hidden>Take screenshot</button>
        <p data-capture-status role="status"></p>
        <img alt="Screenshot preview for this report" hidden>
        <button type="button" data-remove hidden>Remove screenshot</button>
      </div>
      <p data-status role="status" aria-atomic="true"></p>
      <button type="submit">Send feedback</button>
      <button type="button" data-close>Cancel</button>
    </form>
  `;
  const form = dialog.querySelector('form')!;
  const notes = form.querySelector('textarea')!;
  const context = form.querySelector('select')!;
  const error = form.querySelector<HTMLElement>('[data-error]')!;
  const captureStatus = form.querySelector<HTMLElement>('[data-capture-status]')!;
  const status = form.querySelector<HTMLElement>('[data-status]')!;
  const capture = form.querySelector<HTMLButtonElement>('[data-capture]')!;
  const remove = form.querySelector<HTMLButtonElement>('[data-remove]')!;
  const preview = form.querySelector('img')!;
  const submit = form.querySelector<HTMLButtonElement>('[type=submit]')!;
  const closeButton = form.querySelector<HTMLButtonElement>('[data-close]')!;
  let previewImage: Blob | undefined;
  let previewUrl: string | undefined;

  function render() {
    const view = session.view;
    if (notes.value !== view.notes) notes.value = view.notes;
    context.value = view.context;
    notes.readOnly = view.locked;
    context.disabled = view.locked;
    if (error.textContent !== view.error) error.textContent = view.error;
    if (view.error) notes.setAttribute('aria-invalid', 'true');
    else notes.removeAttribute('aria-invalid');
    const captureMessage = view.capturing ? 'Taking screenshot…' : view.captureError;
    if (captureStatus.textContent !== captureMessage) captureStatus.textContent = captureMessage;
    if (status.textContent !== session.statusText) status.textContent = session.statusText;

    if (previewImage !== view.screenshot || (!view.open && previewUrl)) {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewImage = view.open ? view.screenshot : undefined;
      previewUrl = previewImage ? URL.createObjectURL(previewImage) : undefined;
      if (previewUrl) preview.src = previewUrl;
      else preview.removeAttribute('src');
    }
    preview.hidden = !previewUrl;
    capture.hidden = !session.canCapture(view.context);
    capture.setAttribute('aria-disabled', String(view.locked || view.capturing));
    remove.hidden = !previewUrl || view.locked;
    submit.setAttribute('aria-disabled', String(view.status === 'sending' || view.capturing));
    submit.textContent = view.locked && view.status !== 'sending' ? 'Retry delivery' : 'Send feedback';
    closeButton.textContent = view.locked || view.status === 'received' ? 'Close' : 'Cancel';
  }

  function close() {
    if (dialog.open) dialog.close();
    if (!session.view.open) return;
    session.close();
    render();
    if (isMenuOpen() && launcher.isConnected) launcher.focus();
  }

  launcher.addEventListener('click', () => {
    if (!session.open(isMenuOpen())) return;
    try {
      render();
      dialog.showModal();
      notes.focus();
    } catch (error) {
      close();
      throw error;
    }
  });
  const edit = () => {
    session.edit(notes.value, context.value as Context);
    render();
  };
  notes.addEventListener('input', edit);
  context.addEventListener('change', edit);
  capture.addEventListener('click', async () => {
    const result = session.takeScreenshot();
    render();
    await result;
    render();
  });
  remove.addEventListener('click', () => {
    session.removeScreenshot();
    render();
    capture.focus();
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const result = session.submit();
    render();
    if (session.view.error) notes.focus();
    await result;
    render();
  });
  closeButton.addEventListener('click', close);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener('close', () => {
    if (!dialog.open) close();
  });
  // The host's input hold also gates capture-phase handlers and frame polling.
  isolateFeedbackKeys(dialog);

  menu.append(launcher, dialog);
  return {
    close,
    dispose() {
      close();
      launcher.remove();
      dialog.remove();
    },
  };
}
