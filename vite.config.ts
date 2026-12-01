import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const ROOT_DIR = __dirname;
const AUDIO_ROOT = path.resolve(ROOT_DIR, 'audio');

function serveAudioFile(req: IncomingMessage, res: ServerResponse, next: () => void) {
  const urlPath = (req.url || '').split('?')[0];
  if (!urlPath.startsWith('/audio/')) {
    return next();
  }

  const relativePath = decodeURIComponent(urlPath.slice('/audio/'.length));
  const fullPath = path.resolve(AUDIO_ROOT, relativePath);

  // Prevent directory traversal outside /audio
  if (!fullPath.startsWith(AUDIO_ROOT + path.sep)) {
    res.statusCode = 403;
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
    return next();
  }

  const stat = fs.statSync(fullPath);
  const ext = path.extname(fullPath).toLowerCase();
  const contentType =
    ext === '.mp3' ? 'audio/mpeg' : ext === '.json' ? 'application/json; charset=utf-8' : 'application/octet-stream';

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

  const range = req.headers.range;
  if (range && ext === '.mp3') {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    if (match) {
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(parseInt(match[2], 10), stat.size - 1) : stat.size - 1;
      if (start >= stat.size || start > end) {
        res.statusCode = 416;
        res.setHeader('Content-Range', `bytes */${stat.size}`);
        res.end();
        return;
      }
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(fullPath, { start, end }).pipe(res);
      return;
    }
  }

  res.statusCode = 200;
  res.setHeader('Content-Length', String(stat.size));
  fs.createReadStream(fullPath).pipe(res);
}

function localAudioPlugin(): Plugin {
  return {
    name: 'local-quran-audio-middleware',
    configureServer(server) {
      server.middlewares.use(serveAudioFile);
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveAudioFile);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localAudioPlugin()],
  server: {
    host: true,
    port: 5173,
  },
  preview: {
    host: true,
    port: 4173,
  },
});
