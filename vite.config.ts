import { createReadStream, readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const AUDIO: Record<string, string> = {
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.mp4': 'video/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg', '.wav': 'audio/wav', '.flac': 'audio/flac', '.webm': 'video/webm',
};

/**
 * Lets the game play songs from my-music/ while developing. It is not under
 * public/ on purpose: nothing in it can end up in a build.
 */
function myMusic(): Plugin {
  const folder = join(import.meta.dirname, 'my-music');
  const songs = () => { try { return readdirSync(folder).filter(f => AUDIO[extname(f).toLowerCase()]).sort(); } catch { return []; } };
  return {
    name: 'my-music',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/my-music', (req, res) => {
        let name = '?';
        try { name = decodeURIComponent((req.url ?? '/').split('?')[0].slice(1)); } catch { /* a malformed name matches no song */ }
        if (!name) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(songs())); return; }
        // Only names from the listing are served, so no path can climb out of the folder.
        if (!songs().includes(name)) { res.statusCode = 404; res.end(); return; }
        const file = join(folder, name), size = statSync(file).size;
        const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
        let start = 0, end = size - 1;
        if (range && (range[1] || range[2])) {
          start = range[1] ? +range[1] : Math.max(0, size - +range[2]);
          if (range[1] && range[2]) end = Math.min(end, +range[2]);
          if (start > end) { res.statusCode = 416; res.setHeader('Content-Range', `bytes */${size}`); res.end(); return; }
          res.statusCode = 206;
          res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
        }
        res.setHeader('Content-Type', AUDIO[extname(name).toLowerCase()]);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Length', Math.max(0, end - start + 1));
        if (!size) { res.end(); return; }
        const stream = createReadStream(file, { start, end });
        stream.on('error', () => res.destroy());
        res.on('close', () => stream.destroy());
        stream.pipe(res);
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [myMusic()],
  server: { port: 5173, host: '127.0.0.1' },
  build: {
    target: 'es2022',
    sourcemap: true,
    rollupOptions: {
      output: {
        manualChunks: { three: ['three'] },
      },
    },
  },
});
