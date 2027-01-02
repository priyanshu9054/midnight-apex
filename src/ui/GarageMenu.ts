import { CarModel, loadCarTemplate, type CarId, type CarLook } from '../car/CarModel';
import { CARS, GRAPHICS, PAINTS, graphicsFor, recall, remember, lookOf, type Dress } from '../car/garage';
import { SPECS } from '../car/specs';
import type { Track } from '../config/tracks';
import type { RendererCore } from '../core/Renderer';
import { GarageRoom } from '../world/GarageRoom';
import type { MotorAudio } from '../core/MotorAudio';
import { MenuPad } from './menuPad';
import { SongBar } from './SongBar';
import './garage.css';

export interface MyCar { car: CarId; look: CarLook }

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
/** Brake horsepower at the best point of the torque curve, to the nearest five. */
const power = (id: CarId) => Math.round(Math.max(...SPECS[id].torque.map(([rpm, nm]) => rpm * nm / 7127)) / 5) * 5;
const share = (value: number, worst: number, best: number) => Math.min(1, Math.max(.08, (value - worst) / (best - worst)));

/** Pick a car and its paint. The car itself stands in a `GarageRoom` drawn behind these controls. */
export class GarageMenu {
  private readonly root = document.createElement('main');
  private readonly room: GarageRoom;
  private readonly models = new Map<CarId, CarModel>();
  private readonly garage = recall();
  private readonly tiles: HTMLButtonElement[];
  private readonly swatches: HTMLButtonElement[];
  private readonly chips: HTMLButtonElement[];
  private readonly drive: HTMLButtonElement;
  private readonly pad = new MenuPad();
  private polling = 0;
  private done?: (result: MyCar | null) => void;
  private drag?: { id: number; x: number };
  private closed = false;

  constructor(core: RendererCore, private readonly track: Track, audio: MotorAudio, parent: HTMLElement = document.body) {
    this.room = new GarageRoom(core, track.outlook);
    this.root.id = 'garage';
    this.root.innerHTML = `
      <div class="stage"></div>
      <header><h1>Midnight Apex</h1><p>Choose your car</p></header>
      <section class="about" aria-live="polite">
        <p class="mood"></p>
        <h2><span class="title"></span> <i lang="ja"></i></h2>
        <p class="facts"></p>
        <dl>${['Launch', 'Top speed', 'Grip', 'Slide'].map(n => `<div><dt>${n}</dt><dd><i></i></dd><dd class="figure"></dd></div>`).join('')}</dl>
      </section>
      <section class="options">
        <div role="group" aria-label="Paint" class="paints"><h3>Paint <b></b></h3><div class="row">${PAINTS.map(p =>
          `<button type="button" aria-label="${p.name}" title="${p.name}" style="--paint:${hex(p.paint)}"></button>`).join('')}</div></div>
        <div role="group" aria-label="Graphics" class="graphics"><h3>Graphics</h3><div class="row">${GRAPHICS.map(g => `<button type="button">${g.name}</button>`).join('')}</div></div>
        <button type="button" class="drive"><kbd>Enter</kbd> Drive ${track.title}</button>
      </section>
      <nav aria-label="Cars">${CARS.map(c => `<button type="button" class="car"><canvas width="360" height="150"></canvas><span>${c.title}</span></button>`).join('')}</nav>
      <footer><span><kbd>&larr;</kbd><kbd>&rarr;</kbd> Car</span><span><kbd>&uarr;</kbd><kbd>&darr;</kbd> Paint</span><span><kbd>X</kbd> Graphics</span><span><kbd>J</kbd> Music</span><span>Drag to turn</span><button type="button" class="back"><kbd>Esc</kbd> Tracks</button></footer>`;
    const all = (selector: string) => [...this.root.querySelectorAll<HTMLButtonElement>(selector)];
    this.tiles = all('.car'); this.swatches = all('.paints button'); this.chips = all('.graphics button');
    this.drive = this.root.querySelector('.drive')!;
    const press = (buttons: HTMLButtonElement[], act: (i: number) => void) => buttons.forEach((b, i) => b.addEventListener('click', e => {
      act(i);
      // After a mouse click the Enter key should still mean Drive.
      if (e.detail) this.drive.focus({ preventScroll: true });
    }));
    press(this.tiles, i => this.choose(CARS[i].id));
    press(this.swatches, i => this.dress({ paint: PAINTS[i].id }));
    press(this.chips, i => this.dress({ graphics: GRAPHICS[i].id }));
    this.drive.addEventListener('click', () => this.finish(true));
    this.root.querySelector('.back')!.addEventListener('click', () => this.finish(false));

    const stage = this.root.querySelector<HTMLElement>('.stage')!;
    stage.addEventListener('pointerdown', e => { this.drag = { id: e.pointerId, x: e.clientX }; stage.setPointerCapture(e.pointerId); });
    stage.addEventListener('pointermove', e => {
      if (this.drag?.id !== e.pointerId) return;
      this.room.turn((e.clientX - this.drag.x) * .0075);
      this.drag.x = e.clientX;
    });
    for (const end of ['pointerup', 'pointercancel'] as const) stage.addEventListener(end, () => { this.drag = undefined; this.room.release(); });
    new SongBar(audio, this.root);
    parent.append(this.root);
  }

  /** Load the player's car and open the doors. The others follow while they look around. */
  async open(): Promise<void> {
    await this.model(this.garage.car);
    await this.room.open(this.track.outlook.picture);
    this.refresh(true);
    this.measure();
    addEventListener('resize', this.measure);
    void this.fillTiles();
  }

  /** Resolves with the car to drive, or null to go back to the tracks. */
  choice(): Promise<MyCar | null> {
    addEventListener('keydown', this.onKey);
    this.polling = requestAnimationFrame(this.poll);
    this.drive.focus({ preventScroll: true });
    return new Promise(done => { this.done = done; });
  }

  close(): void {
    this.closed = true;
    removeEventListener('resize', this.measure);
    this.room.dispose();
    this.models.forEach(m => m.dispose());
    this.root.remove();
  }

  private get dressed(): Dress { return this.garage.dress[this.garage.car]; }

  private async model(id: CarId): Promise<CarModel> {
    const template = await loadCarTemplate(id);
    let model = this.models.get(id);
    if (!model) this.models.set(id, model = new CarModel(template, lookOf(id, this.garage.dress[id])));
    return model;
  }

  private async fillTiles(): Promise<void> {
    const mine = CARS.findIndex(c => c.id === this.garage.car);
    for (const i of [mine, ...CARS.keys()].filter((v, k, list) => list.indexOf(v) === k)) {
      try {
        const model = await this.model(CARS[i].id);
        if (this.closed) return;
        this.room.portrait(model, this.tiles[i].querySelector('canvas')!);
        this.tiles[i].classList.add('ready');
      } catch (error) { console.warn(`[garage] ${CARS[i].title} did not load`, error); this.tiles[i].disabled = true; }
      // One at a time, between frames, so the picture on screen keeps moving.
      await new Promise(done => setTimeout(done, 30));
    }
  }

  private choose(id: CarId): void {
    if (this.garage.car === id || this.tiles[CARS.findIndex(c => c.id === id)].disabled) return;
    this.garage.car = id;
    remember(this.garage);
    this.labels();
    this.model(id).then(() => { if (!this.closed && this.garage.car === id) this.refresh(true); })
      .catch(error => console.warn('[garage] that car did not load', error));
  }

  private dress(change: Partial<Dress>): void {
    const id = this.garage.car, old = this.models.get(id);
    Object.assign(this.dressed, change);
    remember(this.garage);
    this.labels();
    if (!old) return;
    const model = new CarModel(old.template, lookOf(id, this.dressed));
    this.models.set(id, model);
    this.refresh(false);
    old.dispose();
    this.room.portrait(model, this.tiles[CARS.findIndex(c => c.id === id)].querySelector('canvas')!);
  }

  private refresh(fresh: boolean): void {
    this.room.show(this.models.get(this.garage.car)!, fresh);
    this.labels();
  }

  private labels(): void {
    const { car } = this.garage, info = CARS.find(c => c.id === car)!, spec = SPECS[car], dress = this.dressed;
    const put = (selector: string, text: string) => { this.root.querySelector(selector)!.textContent = text; };
    put('.mood', info.mood); put('.title', info.title); put('h2 i', info.local);
    put('.facts', '');
    for (const fact of [spec.drive === 'AWD' ? 'All-wheel drive' : 'Rear-wheel drive', `${power(car)} hp`, `${spec.mass} kg`]) {
      const span = document.createElement('span'); span.textContent = fact; this.root.querySelector('.facts')!.append(span);
    }
    const bars: [number, string][] = [
      [share(info.zero, 5.6, 3.1), `${info.zero.toFixed(1)} s`], [share(info.top, 225, 286), `${info.top} km/h`],
      [share(info.grip, 1.2, 1.42), `${info.grip.toFixed(2)} g`], [share(info.slide, 8, 47), `${info.slide}°`],
    ];
    this.root.querySelectorAll<HTMLElement>('dl div').forEach((row, i) => {
      row.querySelector<HTMLElement>('dd i')!.style.transform = `scaleX(${bars[i][0]})`;
      row.querySelector('.figure')!.textContent = bars[i][1];
    });
    const mark = (buttons: HTMLButtonElement[], i: number) => buttons.forEach((b, k) => { b.classList.toggle('on', k === i); b.setAttribute('aria-pressed', String(k === i)); });
    mark(this.tiles, CARS.indexOf(info));
    mark(this.swatches, PAINTS.findIndex(p => p.id === dress.paint));
    mark(this.chips, GRAPHICS.findIndex(g => g.id === dress.graphics));
    this.chips.forEach((chip, i) => { chip.hidden = !graphicsFor(car).includes(GRAPHICS[i]); });
    put('.paints b', PAINTS.find(p => p.id === dress.paint)!.name);
    this.reveal();
  }

  /** On a narrow screen the row of cars scrolls; keep the chosen one in the middle of it. */
  private reveal(): void {
    const nav = this.root.querySelector('nav')!, tile = this.tiles[CARS.findIndex(c => c.id === this.garage.car)];
    nav.scrollLeft = tile.offsetLeft - (nav.clientWidth - tile.offsetWidth) / 2;
  }

  private step(what: 'car' | 'paint' | 'graphics', by: number): void {
    const next = <T extends { id: string }>(list: T[], id: string) => list[(list.findIndex(x => x.id === id) + by + list.length) % list.length].id;
    if (what === 'car') this.choose(next(CARS, this.garage.car) as CarId);
    else if (what === 'paint') this.dress({ paint: next(PAINTS, this.dressed.paint) });
    else this.dress({ graphics: next(graphicsFor(this.garage.car), this.dressed.graphics) as Dress['graphics'] });
  }

  private finish(go: boolean): void {
    const done = this.done;
    // Drive waits for the car on show, in case it is still on its way.
    if (!done || (go && !this.models.has(this.garage.car))) return;
    this.done = undefined;
    removeEventListener('keydown', this.onKey);
    cancelAnimationFrame(this.polling);
    done(go ? { car: this.garage.car, look: lookOf(this.garage.car, this.dressed) } : null);
  }

  private readonly measure = () => {
    const options = this.root.querySelector('.options')!.getBoundingClientRect(), nav = this.root.querySelector('nav')!.getBoundingClientRect();
    const tall = innerWidth <= innerHeight;
    const about = this.root.querySelector('.about')!.getBoundingClientRect();
    this.reveal();
    this.room.arrange(tall ? 0 : Math.max(0, 1 - options.left / innerWidth), tall ? 1 - about.top / innerHeight : Math.max(0, 1 - nav.top / innerHeight) * .7 + Math.max(0, 1 - about.top / innerHeight) * .42);
  };

  private readonly onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const act: Record<string, () => void> = {
      ArrowLeft: () => this.step('car', -1), KeyA: () => this.step('car', -1), ArrowRight: () => this.step('car', 1), KeyD: () => this.step('car', 1),
      ArrowUp: () => this.step('paint', -1), KeyW: () => this.step('paint', -1), ArrowDown: () => this.step('paint', 1), KeyS: () => this.step('paint', 1),
      KeyX: () => this.step('graphics', 1),
    };
    if (act[e.code]) { act[e.code](); e.preventDefault(); return; }
    // Enter still held from the track menu must not press Drive.
    if (e.repeat) { if (e.code === 'Enter') e.preventDefault(); return; }
    if (e.code === 'Escape') this.finish(false);
    // A focused button turns Enter into a click by itself.
    else if (e.code === 'Enter' && !this.root.contains(document.activeElement)) this.finish(true);
  };

  private readonly poll = () => {
    this.polling = requestAnimationFrame(this.poll);
    const pad = this.pad.read();
    if (!pad) return;
    if (pad.x) this.step('car', pad.x);
    if (pad.y) this.step('paint', pad.y);
    if (pad.other) this.step('graphics', 1);
    if (pad.turn) { this.room.turn(pad.turn * .045); this.room.release(); }
    if (pad.back) this.finish(false); else if (pad.go) this.finish(true);
  };
}
