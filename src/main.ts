import { Game } from './core/Game';
import type { QualityPreset } from './core/Renderer';

declare global {
  interface Window {
    /** Exposed so the automated smoke test can drive the car and read stats. */
    __game?: Game;
  }
}

async function boot() {
  const container = document.getElementById('app')!;
  const bootScreen = document.getElementById('boot')!;
  const status = document.getElementById('boot-status')!;

  const game = new Game(container);
  window.__game = game;

  const preset = (new URLSearchParams(location.search).get('quality') ?? 'high') as QualityPreset;
  game.setQuality(preset);

  await game.init((msg) => {
    status.textContent = `${msg}…`;
  });

  game.start();
  requestAnimationFrame(() => bootScreen.classList.add('hidden'));
  setTimeout(() => bootScreen.remove(), 700);
}

boot().catch((err) => {
  console.error(err);
  const status = document.getElementById('boot-status');
  if (status) status.textContent = `Failed to start: ${err.message}`;
});
