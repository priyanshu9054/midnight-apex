import type { MotorAudio } from '../core/MotorAudio';
import './song.css';

const icon = (path: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;

/** What is playing, a button that stops it and one that goes on to the next song. The same on every screen. */
export class SongBar {
  readonly root = document.createElement('div');

  /** `driving` leaves the keyboard to the car. */
  constructor(audio: MotorAudio, parent: HTMLElement, driving = false) {
    const quiet = driving ? ' tabindex="-1"' : '';
    this.root.className = 'song';
    this.root.innerHTML = `
      <button type="button" class="play" aria-label="Music on or off"${quiet}>${icon('M6 4h4.5v16H6zM13.5 4H18v16h-4.5z')}${icon('M7 3.5 20 12 7 20.5z')}</button>
      <span class="what" role="status"></span>
      <button type="button" class="next" aria-label="Next song"${quiet}>${icon('M4 4l10.5 8L4 20zM16 4h4v16h-4z')}<kbd>N</kbd></button>`;
    const what = this.root.querySelector('.what')!, [play, next] = this.root.querySelectorAll('button');
    // A click leaves the keyboard where it was.
    this.root.addEventListener('pointerdown', e => e.preventDefault());
    play.addEventListener('click', () => audio.toggleMusic());
    next.addEventListener('click', () => audio.nextSong());
    audio.onSong = (title, on) => {
      const fresh = what.textContent !== title;
      what.textContent = title;
      this.root.classList.toggle('off', !on);
      if (!fresh) return;
      this.root.classList.remove('new');
      void this.root.offsetWidth;
      this.root.classList.add('new');
    };
    parent.append(this.root);
  }
}
