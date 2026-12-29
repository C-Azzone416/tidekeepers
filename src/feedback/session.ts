export const contexts = { game: 'Game view', menu: 'Menu/UI' } as const;
export type Context = keyof typeof contexts;

export type Report = Readonly<{
  id: string;
  context: Context;
  notes: string;
  screenshot?: Blob;
}>;

export type Delivery =
  | { state: 'queued' }
  | { state: 'received'; reportId: string };

export interface FeedbackAdapter {
  // Repeated calls with the same ID must reuse or look up that submission.
  send(report: Report): Promise<Delivery>;
}

export type CaptureProvider = () => Promise<{ image: Blob; nonblank: boolean }>;

export interface SessionOptions {
  adapter?: FeedbackAdapter;
  capture?: Partial<Record<Context, CaptureProvider>>;
  isOnline?: () => boolean;
  createId?: () => string;
  // Return a release function that restores the prior session/input state.
  hold?: () => () => void;
}

type Status = 'draft' | 'sending' | 'queued' | 'received' | 'failed' | 'offline' | 'unconfigured';
export const maxNotes = 2000;

export class FeedbackSession {
  #options: SessionOptions;
  #release?: () => void;
  #captureRequest?: object;
  #pending?: Report;
  #state = {
    open: false,
    context: 'game' as Context,
    notes: '',
    screenshot: undefined as Blob | undefined,
    status: 'draft' as Status,
    error: '',
    captureError: '',
  };

  constructor(options: SessionOptions = {}) {
    this.#options = options;
  }

  get view() {
    return {
      ...this.#state,
      locked: !!this.#pending,
      capturing: !!this.#captureRequest,
      canStartNewDraft: this.#canStartNewDraft,
    };
  }

  open(menuOpen: boolean) {
    if (!menuOpen || this.#state.open) return false;
    this.#release = this.#options.hold?.();
    this.#state.open = true;
    return true;
  }

  close() {
    if (!this.#state.open) return;
    this.#state.open = false;
    this.#captureRequest = undefined;
    this.#state.captureError = '';
    const release = this.#release;
    this.#release = undefined;
    release?.();
  }

  edit(notes: string, context: Context) {
    if (!this.#state.open || this.#pending) return;
    if (context !== this.#state.context) this.removeScreenshot();
    this.#state.notes = notes;
    this.#state.context = context;
    this.#state.error = '';
    this.#state.status = 'draft';
  }

  canCapture(context: Context) {
    return !!(this.#options.adapter && this.#options.capture?.[context]);
  }

  removeScreenshot() {
    if (!this.#state.open || this.#pending) return;
    this.#captureRequest = undefined;
    this.#state.screenshot = undefined;
    this.#state.captureError = '';
  }

  async takeScreenshot() {
    const { context } = this.#state;
    const provider = this.#options.capture?.[context];
    if (!this.#state.open || this.#pending || this.#captureRequest || !provider || !this.canCapture(context)) return;
    // Invalidated by close, removal, or a change of context.
    const request = {};
    this.#captureRequest = request;
    this.#state.captureError = '';
    try {
      const { image, nonblank } = await provider();
      if (this.#captureRequest !== request) return;
      if (!nonblank || image.type !== 'image/png' || !image.size) {
        this.#state.captureError = 'The screenshot was blank or unavailable. You can still send notes.';
        return;
      }
      this.#state.screenshot = image;
    } catch {
      if (this.#captureRequest === request) {
        this.#state.captureError = 'Could not take a screenshot. You can still send notes.';
      }
    } finally {
      if (this.#captureRequest === request) this.#captureRequest = undefined;
    }
  }

  get #canStartNewDraft() {
    return this.#state.open && (this.#state.status === 'failed' || this.#state.status === 'queued');
  }

  startNewDraft() {
    if (!this.#canStartNewDraft) return false;
    this.#pending = undefined;
    this.removeScreenshot();
    this.#state.notes = '';
    this.#state.error = '';
    this.#state.status = 'draft';
    return true;
  }

  async submit() {
    if (!this.#state.open || this.#state.status === 'sending' || this.#captureRequest) return;
    const notes = this.#state.notes.trim();
    if (!notes || this.#state.notes.length > maxNotes) {
      this.#state.error = `Enter a note of 1 to ${maxNotes} characters.`;
      return;
    }
    const adapter = this.#options.adapter;
    if (!adapter) {
      this.#state.status = 'unconfigured';
      return;
    }
    if (this.#options.isOnline?.() === false) {
      // Keep the prior delivery result and its available actions on an offline retry.
      if (!this.#pending) this.#state.status = 'offline';
      return;
    }

    this.#pending ??= Object.freeze({
      id: (this.#options.createId ?? (() => crypto.randomUUID()))(),
      context: this.#state.context,
      notes,
      ...(this.#state.screenshot ? { screenshot: this.#state.screenshot } : {}),
    });
    this.#state.status = 'sending';
    try {
      const result = await adapter.send(this.#pending);
      if (result.state === 'queued') {
        this.#state.status = 'queued';
      } else if (result.state === 'received' && result.reportId === this.#pending.id) {
        this.#pending = undefined;
        this.#state.notes = '';
        this.#state.screenshot = undefined;
        this.#state.captureError = '';
        this.#state.status = 'received';
      } else {
        this.#state.status = 'failed';
      }
    } catch {
      this.#state.status = 'failed';
    }
  }

  get statusText() {
    switch (this.#state.status) {
      case 'draft': return this.#options.adapter ? 'Draft' : 'Feedback delivery is unconfigured. You can keep a draft while you play.';
      case 'sending': return 'Sending feedback…';
      case 'queued': return 'Queued. Waiting for a receipt.';
      case 'received': return 'Feedback received.';
      case 'failed': return 'Delivery could not be confirmed. Retry the same report or close and return later.';
      case 'offline': return 'You are offline. Your notes are still here. Try again when you are online.';
      case 'unconfigured': return 'Feedback delivery is unconfigured. Your draft is still here.';
    }
  }
}
