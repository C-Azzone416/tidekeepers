import { mountFeedback } from './form.ts';
import type { Context, Delivery, FeedbackAdapter } from './session.ts';
import { prepareLocalFeedback } from './vendor/framebriar/adapters/browser/local-export.mjs';

const state = document.querySelector('#state')!;
const settings = document.querySelector<HTMLSelectElement>('#delivery')!;
const menu = document.querySelector<HTMLElement>('#menu')!;
const openMenu = document.querySelector<HTMLButtonElement>('#open-menu')!;
const resume = document.querySelector<HTMLButtonElement>('#resume')!;
const player = { x: 12, y: 9, camera: 'shore' };
let held = false;
const tried = new Set<string>();
const receipts = new Map<string, Delivery>();

const mock: FeedbackAdapter = {
  async send(report) {
    const mode = settings.value;
    await new Promise((resolve) => setTimeout(resolve, 300));
    const existing = receipts.get(report.id);
    if (existing) return existing;
    const retry = tried.has(report.id);
    if (!retry) {
      await prepareLocalFeedback({
        blob: report.screenshot ?? null,
        notes: report.notes,
        captureContext: {
          gameId: 'tidekeepers-mock',
          scene: report.context,
          sessionId: 'mock-harness',
          platform: 'mock',
          input: 'unknown',
          capturedAt: new Date().toISOString(),
        },
      });
    }
    tried.add(report.id);
    if (!retry && mode === 'failed') throw new Error('Mock delivery failed');
    if (!retry && mode === 'queued') return { state: 'queued' };
    const receipt = { state: 'received', reportId: report.id } as const;
    receipts.set(report.id, receipt);
    return receipt;
  },
};

// Synthetic images only. Renderer capture belongs to the later engine hook.
async function sampleImage(context: Context) {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 160;
  const drawing = canvas.getContext('2d')!;
  drawing.fillStyle = context === 'game' ? '#24515c' : '#563e63';
  drawing.fillRect(0, 0, canvas.width, canvas.height);
  drawing.font = '24px system-ui';
  drawing.fillStyle = '#ffffff';
  drawing.fillText(context === 'game' ? 'Mock game view' : 'Mock menu view', 24, 54);
  drawing.fillText(`Position ${player.x}, ${player.y} · ${player.camera}`, 24, 104);
  const image = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!image) throw new Error('No mock image');
  return { image, nonblank: true };
}

function renderState() {
  state.textContent = `Position ${player.x}, ${player.y} · Camera ${player.camera} · ${held || !menu.hidden ? 'Paused' : 'Playing'}`;
}

function hold() {
  const prior = held;
  held = true;
  renderState();
  return () => {
    held = prior;
    renderState();
  };
}

// Separate sessions keep a mock receipt from being confused with an unconfigured draft.
const mockForm = mountFeedback({
  menu,
  isMenuOpen: () => !menu.hidden,
  adapter: mock,
  isOnline: () => settings.value !== 'offline',
  capture: { game: () => sampleImage('game'), menu: () => sampleImage('menu') },
  hold,
});
const unavailableMenu = document.createElement('div');
menu.append(unavailableMenu);
const unavailableForm = mountFeedback({ menu: unavailableMenu, isMenuOpen: () => !menu.hidden, hold });
const mockLauncher = menu.querySelector<HTMLButtonElement>('[aria-haspopup=dialog]')!;

function setMenu(open: boolean) {
  if (!open) {
    mockForm.close();
    unavailableForm.close();
  }
  menu.hidden = !open;
  settings.disabled = open;
  openMenu.setAttribute('aria-expanded', String(open));
  (open ? resume : openMenu).focus();
  renderState();
}

settings.addEventListener('change', () => {
  const unconfigured = settings.value === 'unconfigured';
  mockLauncher.hidden = unconfigured;
  unavailableMenu.hidden = !unconfigured;
});
settings.dispatchEvent(new Event('change'));
openMenu.addEventListener('click', () => setMenu(menu.hasAttribute('hidden')));
resume.addEventListener('click', () => setMenu(false));
window.addEventListener('keydown', (event) => {
  if (held || !menu.hidden || event.target instanceof HTMLSelectElement) return;
  switch (event.key) {
    case 'ArrowLeft': player.x--; break;
    case 'ArrowRight': player.x++; break;
    case 'ArrowUp': player.y--; break;
    case 'ArrowDown': player.y++; break;
    case 'c': player.camera = player.camera === 'shore' ? 'inland' : 'shore'; break;
    default: return;
  }
  event.preventDefault();
  renderState();
});
renderState();
