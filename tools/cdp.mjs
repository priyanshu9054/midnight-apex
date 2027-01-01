/**
 * Minimal Chrome DevTools Protocol client.
 *
 * Node 22+ ships a global WebSocket, so driving a real Chrome needs no
 * dependencies at all. Used by tools/smoke.mjs to play the game and take
 * screenshots the way a person would.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export async function launchChrome({ port = 9335, width = 1920, height = 1080, headless = false } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'ma-chrome-'));
  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`,
    '--window-position=0,0',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--autoplay-policy=no-user-gesture-required',
    '--hide-scrollbars',
    'about:blank',
  ];
  if (headless) args.unshift('--headless=new');

  const proc = spawn(CHROME, args, { stdio: 'ignore', detached: false });
  // The profile is of no use to anyone once the browser is gone.
  process.once('exit', () => { proc.kill('SIGKILL'); try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 60 }); } catch { /* the system clears its temporary folder */ } });

  const deadline = Date.now() + 20000;
  let version = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) {
        version = await res.json();
        break;
      }
    } catch {
      /* not up yet */
    }
    await sleep(150);
  }
  if (!version) {
    proc.kill();
    throw new Error('Chrome did not expose a debugging port');
  }
  return { proc, port, wsUrl: version.webSocketDebuggerUrl, browser: version.Browser };
}

export class CdpSession {
  #ws;
  #nextId = 1;
  #pending = new Map();
  #handlers = new Map();
  sessionId = null;

  static async connect(wsUrl) {
    const s = new CdpSession();
    s.#ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => {
      s.#ws.addEventListener('open', res, { once: true });
      s.#ws.addEventListener('error', rej, { once: true });
    });
    s.#ws.addEventListener('message', (ev) => s.#onMessage(JSON.parse(ev.data)));
    return s;
  }

  #onMessage(msg) {
    if (msg.id !== undefined) {
      const p = this.#pending.get(msg.id);
      if (!p) return;
      this.#pending.delete(msg.id);
      if (msg.error) p.reject(new Error(`${msg.error.message} (${JSON.stringify(msg.error.data ?? '')})`));
      else p.resolve(msg.result);
      return;
    }
    const list = this.#handlers.get(msg.method);
    if (list) for (const fn of list) fn(msg.params, msg.sessionId);
  }

  on(method, fn) {
    const list = this.#handlers.get(method) ?? [];
    list.push(fn);
    this.#handlers.set(method, list);
  }

  send(method, params = {}, sessionId = this.sessionId) {
    const id = this.#nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    this.#ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.#pending.set(id, { resolve, reject }));
  }

  async openPage(url) {
    const { targetId } = await this.send('Target.createTarget', { url: 'about:blank' }, null);
    const { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true }, null);
    this.sessionId = sessionId;
    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Log.enable');
    await this.send('Page.navigate', { url });
    // Without a window nothing has the focus, and key presses would go nowhere.
    await this.send('Page.bringToFront');
    await this.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    return targetId;
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text);
    }
    return res.result.value;
  }

  async waitFor(expression, { timeout = 30000, interval = 120 } = {}) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      try {
        if (await this.evaluate(expression)) return true;
      } catch {
        /* page may still be loading */
      }
      await sleep(interval);
    }
    throw new Error(`Timed out waiting for: ${expression}`);
  }

  async key(action, { code, key, vk }) {
    await this.send('Input.dispatchKeyEvent', {
      type: action === 'down' ? 'keyDown' : 'keyUp',
      code,
      key,
      windowsVirtualKeyCode: vk,
      nativeVirtualKeyCode: vk,
      autoRepeat: false,
    });
  }

  async screenshot(path) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const { writeFile } = await import('node:fs/promises');
    await writeFile(path, Buffer.from(data, 'base64'));
    return path;
  }

  close() {
    this.#ws.close();
  }
}

export const KEYS = {
  w: { code: 'KeyW', key: 'w', vk: 87 },
  a: { code: 'KeyA', key: 'a', vk: 65 },
  s: { code: 'KeyS', key: 's', vk: 83 },
  d: { code: 'KeyD', key: 'd', vk: 68 },
  c: { code: 'KeyC', key: 'c', vk: 67 },
  r: { code: 'KeyR', key: 'r', vk: 82 },
  space: { code: 'Space', key: ' ', vk: 32 },
  shift: { code: 'ShiftLeft', key: 'Shift', vk: 16 },
};

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
