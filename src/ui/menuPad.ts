const BUTTONS = { go: [0, 9], back: [1], other: [2, 3], fewer: [4, 5] } as const;

/** Menu moves from whichever gamepad is connected, each reported once per press. */
export class MenuPad {
  /** Anything still held from the last screen does not count. */
  private was = { x: 0, y: 0, go: true, back: true, other: true, fewer: true };

  read() {
    const pad = navigator.getGamepads?.().find(p => p?.connected);
    if (!pad) return null;
    const down = (i: number) => !!pad.buttons[i]?.pressed, tilt = (v = 0) => Math.abs(v) > .5 ? Math.sign(v) : 0;
    const any = (list: readonly number[]) => list.some(down);
    const now = {
      x: down(14) ? -1 : down(15) ? 1 : tilt(pad.axes[0]), y: down(12) ? -1 : down(13) ? 1 : tilt(pad.axes[1]),
      go: any(BUTTONS.go), back: any(BUTTONS.back), other: any(BUTTONS.other), fewer: any(BUTTONS.fewer),
    };
    const { was } = this;
    this.was = now;
    return {
      x: now.x !== was.x ? now.x : 0, y: now.y !== was.y ? now.y : 0,
      go: now.go && !was.go, back: now.back && !was.back, other: now.other && !was.other, fewer: now.fewer && !was.fewer,
      /** Right stick, for turning things round. */
      turn: Math.abs(pad.axes[2] ?? 0) > .18 ? pad.axes[2] : 0,
    };
  }
}
