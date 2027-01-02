import { Game } from './core/Game';
import { MotorAudio } from './core/MotorAudio';
import { RendererCore, type QualityPreset } from './core/Renderer';
import { lookOf, recall } from './car/garage';
import { GarageMenu, type MyCar } from './ui/GarageMenu';
import { trackById } from './config/tracks';
import { driverName } from './core/driver';
import { TrackMenu } from './ui/TrackMenu';

declare global {
  interface Window {
    /** Exposed so the automated smoke test can drive the car and read stats. */
    __game?: Game;
  }
}

/** What the loading screen says. The start screen takes over from the plain one in index.html. */
let say = (text: string) => { document.getElementById('boot-status')!.textContent = text; };

/** Change the address without loading anything, so a refresh stays here and Back goes to the screen before. */
function step(change: (params: URLSearchParams) => void): void {
  const url = new URL(location.href);
  change(url.searchParams);
  history.pushState(null, '', url);
}

/** Name and track, then car, then race. An address that already names the track skips to the race, or to the garage with `garage=1`. */
async function boot() {
  const bootScreen = document.getElementById('boot')!;
  const params = new URLSearchParams(location.search);
  const proving = params.get('scene') === 'track';
  const quality = (params.get('quality') ?? 'high') as QualityPreset;
  addEventListener('popstate', () => location.reload());
  // One soundtrack from the first menu to the finish line.
  const audio = new MotorAudio();

  let menu = proving ? undefined : new TrackMenu(audio);
  let track = trackById(params.get('scene'));
  let garage = params.has('garage');
  if (menu) {
    say = text => menu!.say(text);
    bootScreen.remove();
    if (track) void menu.open(track.id);
    else {
      track = await menu.choose();
      garage = true;
      step(p => { p.set('scene', track!.id); p.set('garage', '1'); });
    }
  }

  const core = new RendererCore(document.getElementById('app')!);
  core.setQuality(quality);
  const saved = recall();
  let mine: MyCar = { car: saved.car, look: lookOf(saved.car, saved.dress[saved.car]) };
  if (menu && track && garage) {
    say('Opening the garage…');
    let room: GarageMenu | undefined;
    try {
      room = new GarageMenu(core, track, audio);
      await room.open();
      menu.close();
      const choice = await room.choice();
      if (!choice) { location.assign(tracksAddress()); return; }
      mine = choice;
      menu = new TrackMenu(audio);
      await menu.open(track.id, true);
    } catch (error) { console.warn('[garage] unavailable, driving the last car', error); }
    room?.close();
    // Start the race at full sharpness, whatever the garage settled on.
    core.setQuality(quality);
    step(p => p.delete('garage'));
  }

  const game = new Game(core, mine, audio, driverName());
  window.__game = game;
  game.scene_name = proving ? 'track' : track!.id;
  await game.init(msg => say(`${msg}…`));
  game.start();

  if (menu) requestAnimationFrame(() => menu!.close());
  else {
    requestAnimationFrame(() => bootScreen.classList.add('hidden'));
    setTimeout(() => bootScreen.remove(), 700);
  }
}

function tracksAddress(): URL {
  const url = new URL(location.href);
  url.searchParams.delete('scene');
  url.searchParams.delete('garage');
  return url;
}

boot().catch((err) => {
  console.error(err);
  say(`Failed to start: ${err.message}`);
});
