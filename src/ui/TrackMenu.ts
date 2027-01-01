import { TRACKS, type Track, type TrackId } from '../config/tracks';
import { keepLevel, LEVELS, recallLevel, type LevelId } from '../core/level';
import { driverName, keepName, NAME_ROOM, NOBODY, tidyName } from '../core/driver';
import { MenuPad } from './menuPad';
import './menu.css';

const LAST = 'midnight-apex.track';

/**
 * The start screen: who is driving and how good the rivals are, then one tall picture per track, the chosen one wider. Once a
 * track is picked its picture fills the screen and stays up while it loads.
 */
export class TrackMenu {
  private readonly root = document.createElement('main');
  private readonly panels: HTMLButtonElement[];
  private readonly status: HTMLElement;
  private readonly form: HTMLFormElement;
  private readonly field: HTMLInputElement;
  private readonly level: HTMLFieldSetElement;
  private at = 0;
  private settling = false;
  private picked?: (track: Track) => void;
  private polling = 0;
  private readonly pad = new MenuPad();

  constructor(parent: HTMLElement = document.body) {
    this.root.id = 'menu';
    this.root.innerHTML = `
      <header><h1>Midnight Apex</h1><p class="ask">Choose a track</p></header>
      <form class="driver" novalidate>
        <label for="driver-name">Driver</label>
        <input id="driver-name" type="text" placeholder="${NOBODY}" autocomplete="nickname" autocapitalize="words" spellcheck="false" enterkeyhint="done">
        <button type="submit">Continue</button>
      </form>
      <fieldset class="level">
        <legend>Rivals</legend>
        <div>${LEVELS.map(l => `<label><input type="radio" name="level" value="${l.id}"><span>${l.title}</span></label>`).join('')}</div>
        <p aria-live="polite"></p>
      </fieldset>
      <div class="tracks">${TRACKS.map(t => `
        <button type="button" class="track" style="--focus:${t.focus}%">
          <img src="${import.meta.env.BASE_URL}${t.picture}" alt="" draggable="false">
          <span class="about">
            <span class="mood">${t.mood}</span>
            <span class="title">${t.title} <i lang="ja">${t.local}</i></span>
            <span class="facts">${t.facts.map(f => `<span>${f}</span>`).join('')}</span>
            <span class="go" aria-hidden="true"><kbd>Enter</kbd> Drive</span>
          </span>
        </button>`).join('')}
      </div>
      <footer><span><kbd>&larr;</kbd><kbd>&rarr;</kbd> Choose</span> <span><kbd>L</kbd> Rivals</span> <span><kbd>C</kbd> Change name</span> <span><kbd>J</kbd> Music</span></footer>
      <p class="loading" role="status"></p>`;
    this.panels = [...this.root.querySelectorAll<HTMLButtonElement>('.track')];
    this.status = this.root.querySelector('.loading')!;
    this.form = this.root.querySelector('form')!;
    this.level = this.root.querySelector('.level')!;
    this.level.addEventListener('change', e => this.setLevel((e.target as HTMLInputElement).value as LevelId));
    this.setLevel(recallLevel().id, false);
    this.field = this.root.querySelector('input')!;
    this.field.addEventListener('input', () => {
      // Counted in letters as people see them, so nothing is cut in half.
      const letters = [...this.field.value];
      if (letters.length > NAME_ROOM) this.field.value = letters.slice(0, NAME_ROOM).join('');
      this.fitField();
    });
    this.field.addEventListener('blur', () => this.named());
    this.form.addEventListener('submit', e => { e.preventDefault(); this.panels[this.at].focus({ preventScroll: true }); });
    this.panels.forEach((panel, i) => {
      panel.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') this.select(i); });
      panel.addEventListener('focus', () => this.select(i));
      panel.addEventListener('click', () => { if (!this.settling) this.pick(i); });
    });
    parent.append(this.root);
  }

  /** Wait for the player to choose. */
  choose(): Promise<Track> {
    let last: string | null = null;
    try { last = localStorage.getItem(LAST); } catch { /* private browsing */ }
    this.select(Math.max(0, TRACKS.findIndex(t => t.id === last)));
    this.field.value = driverName();
    this.fitField();
    if (this.field.value) this.panels[this.at].focus({ preventScroll: true });
    else this.askName();
    addEventListener('keydown', this.onKey);
    this.polling = requestAnimationFrame(this.poll);
    return new Promise(done => { this.picked = done; });
  }

  /** Go straight to the loading picture of one track. Resolves once it covers whatever was on screen. */
  async open(id: TrackId, fade = false): Promise<void> {
    const i = TRACKS.findIndex(t => t.id === id);
    this.select(i);
    this.fill(i);
    if (!fade) return;
    this.root.classList.add('gone');
    await new Promise(done => setTimeout(done, 40));
    this.root.classList.remove('gone');
    await new Promise(done => setTimeout(done, 620));
  }

  say(text: string): void { this.status.textContent = text; }

  close(): void {
    this.root.classList.add('gone');
    setTimeout(() => this.root.remove(), 700);
  }

  /** First visit: the name comes before the tracks. Enter, a click anywhere else or a pad button moves on. */
  private askName(): void {
    this.root.classList.add('naming');
    this.root.querySelector('.ask')!.textContent = 'Who is driving?';
    this.form.querySelector('label')!.textContent = 'Your name';
    this.field.focus({ preventScroll: true });
  }

  /** Takes whatever is in the field. Leaving it empty races as the placeholder says. */
  private named(): void {
    const name = tidyName(this.field.value);
    this.field.value = name;
    this.fitField();
    if (name || !this.root.classList.contains('naming')) keepName(name);
    if (!this.root.classList.contains('naming') || !document.hasFocus()) return;
    this.root.classList.remove('naming');
    this.root.querySelector('.ask')!.textContent = 'Choose a track';
    this.form.querySelector('label')!.textContent = 'Driver';
    // The press that put the field away should not also start a race.
    this.settling = true;
    setTimeout(() => { this.settling = false; }, 250);
  }

  private setLevel(id: LevelId, keep = true): void {
    for (const input of this.level.querySelectorAll('input')) input.checked = input.value === id;
    this.level.querySelector('p')!.textContent = LEVELS.find(l => l.id === id)!.about;
    if (keep) keepLevel(id);
  }

  /** Easy, Medium, Hard and round again, for keys and pads. */
  private nextLevel(): void {
    const now = LEVELS.findIndex(l => l.id === this.level.querySelector<HTMLInputElement>('input:checked')?.value);
    this.setLevel(LEVELS[(now + 1) % LEVELS.length].id);
  }

  private fitField(): void { this.field.style.setProperty('--letters', String(Math.max([...this.field.value].length, NOBODY.length) + 1)); }

  private select(i: number): void {
    if (this.root.classList.contains('chosen')) return;
    this.at = i;
    this.panels.forEach((panel, k) => panel.classList.toggle('on', k === i));
  }

  private move(by: number): void {
    const next = Math.min(this.panels.length - 1, Math.max(0, this.at + by));
    this.select(next);
    this.panels[next].focus({ preventScroll: true });
  }

  private pick(i: number): void {
    if (!this.picked) return;
    const done = this.picked;
    this.picked = undefined;
    this.named();
    removeEventListener('keydown', this.onKey);
    cancelAnimationFrame(this.polling);
    try { localStorage.setItem(LAST, TRACKS[i].id); } catch { /* private browsing */ }
    this.select(i);
    this.fill(i);
    // Loading keeps the page busy, so let the picture finish opening first.
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(() => done(TRACKS[i]), still ? 60 : 560);
  }

  private fill(i: number): void {
    this.root.classList.add('chosen');
    this.form.inert = this.level.inert = true;
    this.panels.forEach((panel, k) => { panel.disabled = true; panel.classList.toggle('off', k !== i); });
  }

  private readonly onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (this.form.contains(e.target as Node)) {
      if (e.code === 'Escape' && !e.isComposing) this.panels[this.at].focus({ preventScroll: true });
      return;
    }
    // Arrows belong to the level buttons while one of them has the focus.
    if (this.level.contains(e.target as Node) && e.code.startsWith('Arrow')) return;
    if (e.code === 'KeyC') { this.field.focus({ preventScroll: true }); this.field.select(); e.preventDefault(); }
    else if (e.code === 'KeyL' && !e.repeat) this.nextLevel();
    else if (['ArrowLeft', 'ArrowUp', 'KeyA'].includes(e.code)) { this.move(-1); e.preventDefault(); }
    else if (['ArrowRight', 'ArrowDown', 'KeyD'].includes(e.code)) { this.move(1); e.preventDefault(); }
    // A focused panel turns Enter into a click by itself.
    else if (e.code === 'Enter' && !e.repeat && !this.panels.includes(document.activeElement as HTMLButtonElement)) this.pick(this.at);
  };

  private readonly poll = () => {
    this.polling = requestAnimationFrame(this.poll);
    const pad = this.pad.read();
    if (document.activeElement === this.field) {
      if (pad && (pad.go || pad.back || pad.x || pad.y)) this.panels[this.at].focus({ preventScroll: true });
      return;
    }
    if (pad?.x) this.move(pad.x);
    if (pad?.y) this.move(pad.y);
    if (pad?.other) this.nextLevel();
    if (pad?.go) this.pick(this.at);
  };
}
