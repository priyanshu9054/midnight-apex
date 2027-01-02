import { TRACKS, type Track, type TrackId } from '../config/tracks';
import { keepLevel, LEVELS, recallLevel, type LevelId } from '../core/level';
import { FEWEST, keepDrivers, recallDrivers } from '../core/grid';
import { GRID } from '../core/roster';
import { driverName, keepName, NAME_ROOM, NOBODY, tidyName } from '../core/driver';
import { rankOf, recallStanding } from '../core/standing';
import type { MotorAudio } from '../core/MotorAudio';
import { MenuPad } from './menuPad';
import { SongBar } from './SongBar';
import './menu.css';

const LAST = 'midnight-apex.track';

/**
 * The start screen: who is driving, how good the rivals are and how many line up, then one tall picture per track, the chosen one wider. Once a
 * track is picked its picture fills the screen and stays up while it loads.
 */
export class TrackMenu {
  private readonly root = document.createElement('main');
  private readonly panels: HTMLButtonElement[];
  private readonly status: HTMLElement;
  private readonly form: HTMLFormElement;
  private readonly field: HTMLInputElement;
  private readonly song: HTMLElement;
  private readonly rules: HTMLElement;
  private readonly level: HTMLFieldSetElement;
  private readonly count: HTMLFieldSetElement;
  private at = 0;
  private settling = false;
  private picked?: (track: Track) => void;
  private polling = 0;
  private readonly pad = new MenuPad();

  constructor(audio: MotorAudio, parent: HTMLElement = document.body) {
    this.root.id = 'menu';
    this.root.innerHTML = `
      <header><h1>Midnight Apex</h1><p class="ask">Choose a track</p></header>
      <form class="driver" novalidate>
        <label for="driver-name">Driver</label>
        <input id="driver-name" type="text" placeholder="${NOBODY}" autocomplete="nickname" autocapitalize="words" spellcheck="false" enterkeyhint="done">
        <button type="submit">Continue</button>
        <p class="known"></p>
      </form>
      <section class="rules"><fieldset class="level">
        <legend>Rivals</legend>
        <div>${LEVELS.map(l => `<label><input type="radio" name="level" value="${l.id}"><span>${l.title}</span></label>`).join('')}</div>
        <p aria-live="polite"></p>
      </fieldset>
      <fieldset class="level count">
        <legend>Drivers</legend>
        <div>${Array.from({ length: GRID - FEWEST + 1 }, (_, i) => i + FEWEST).map(n => `<label><input type="radio" name="drivers" value="${n}" aria-label="${n} drivers"><span>${n}</span></label>`).join('')}</div>
      </fieldset></section>
      <div class="tracks">${TRACKS.map(t => `
        <button type="button" class="track" style="--focus:${t.focus}%">
          <img src="${import.meta.env.BASE_URL}${t.picture}" alt="" draggable="false">
          <span class="about">
            <span class="mood">${t.mood}</span>
            <span class="title">${t.title} <i lang="${t.id === 'port' ? 'en' : 'ja'}">${t.local}</i></span>
            <span class="facts">${t.facts.map(f => `<span>${f}</span>`).join('')}</span>
            <span class="go" aria-hidden="true"><kbd>Enter</kbd> Drive</span>
          </span>
        </button>`).join('')}
      </div>
      <footer><span><kbd>&larr;</kbd><kbd>&rarr;</kbd> Choose</span> <span><kbd>L</kbd> Rivals</span> <span><kbd>G</kbd> Drivers</span> <span><kbd>C</kbd> Change name</span> <span><kbd>J</kbd> Music</span></footer>
      <p class="loading" role="status"></p>`;
    this.panels = [...this.root.querySelectorAll<HTMLButtonElement>('.track')];
    this.status = this.root.querySelector('.loading')!;
    this.form = this.root.querySelector('form')!;
    this.rules = this.root.querySelector('.rules')!;
    this.level = this.rules.querySelector('.level')!;
    this.count = this.rules.querySelector('.count')!;
    this.count.addEventListener('change', e => this.setCount(Number((e.target as HTMLInputElement).value)));
    this.setCount(recallDrivers(), false);
    this.level.addEventListener('change', e => this.setLevel((e.target as HTMLInputElement).value as LevelId));
    this.setLevel(recallLevel().id, false);
    this.field = this.form.querySelector('input')!;
    this.showStanding();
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
    this.song = new SongBar(audio, this.root).root;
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

  /** What the player's name is worth by now, and who is waiting for them. Nothing before the first race. */
  private showStanding(): void {
    const { reputation, races, wants } = recallStanding(), line = this.form.querySelector('.known')!;
    if (!races) return;
    line.textContent = `${rankOf(reputation).title}  ·  ${reputation.toLocaleString('en')} rep`;
    if (!wants) return;
    const call = document.createElement('b');
    call.textContent = `${wants.name} wants a rematch`;
    line.append(' ', call);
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

  /** How many line up, the player included. */
  private setCount(count: number, keep = true): void {
    for (const input of this.count.querySelectorAll('input')) input.checked = Number(input.value) === count;
    if (keep) keepDrivers(count);
  }

  /** One fewer, and after a duel a full grid again. */
  private nextCount(): void {
    const now = Number(this.count.querySelector<HTMLInputElement>('input:checked')?.value);
    this.setCount(now > FEWEST ? now - 1 : GRID);
  }

  private fitField(): void { this.field.style.setProperty('--letters', String(Math.max([...this.field.value].length, NOBODY.length) + 1)); }

  private select(i: number): void {
    if (this.root.classList.contains('chosen')) return;
    this.at = i;
    this.panels.forEach((panel, k) => panel.classList.toggle('on', k === i));
  }

  private move(by: number): void {
    const next = (this.at + by + this.panels.length) % this.panels.length;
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
    this.form.inert = this.rules.inert = this.song.inert = true;
    this.panels.forEach((panel, k) => { panel.disabled = true; panel.classList.toggle('off', k !== i); });
  }

  private readonly onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (this.form.contains(e.target as Node)) {
      if (e.code === 'Escape' && !e.isComposing) this.panels[this.at].focus({ preventScroll: true });
      return;
    }
    // Arrows belong to these buttons while one of them has the focus.
    if (this.rules.contains(e.target as Node) && e.code.startsWith('Arrow')) return;
    if (e.code === 'KeyC') { this.field.focus({ preventScroll: true }); this.field.select(); e.preventDefault(); }
    else if (e.code === 'KeyL' && !e.repeat) this.nextLevel();
    else if (e.code === 'KeyG' && !e.repeat) this.nextCount();
    else if (['ArrowLeft', 'ArrowUp', 'KeyA'].includes(e.code)) { this.move(-1); e.preventDefault(); }
    else if (['ArrowRight', 'ArrowDown', 'KeyD'].includes(e.code)) { this.move(1); e.preventDefault(); }
    // Reached with Tab, the song's own buttons answer to Enter.
    else if (this.song.contains(e.target as Node)) return;
    // Mouse hover can move the highlighted track away from the focused button.
    else if (e.code === 'Enter' && !e.repeat) { e.preventDefault(); this.pick(this.at); }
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
    if (pad?.fewer) this.nextCount();
    if (pad?.go) this.pick(this.at);
  };
}
