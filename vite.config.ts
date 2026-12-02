import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import {
  handleAuthMeHttp,
  handleGoogleSignInHttp,
  handleLogoutHttp,
} from './lib/googleAuth.mjs';
import { handleR2AudioHttp } from './lib/r2Presign.mjs';

const ROOT_DIR = __dirname;
const AUDIO_ROOT = path.resolve(ROOT_DIR, 'audio');

function serveApiRoutes(req: IncomingMessage, res: ServerResponse, next: () => void) {
  const urlPath = (req.url || '').split('?')[0];
  if (urlPath === '/api/r2-audio') {
    handleR2AudioHttp(req, res, ROOT_DIR);
    return;
  }
  if (urlPath === '/api/auth/me') {
    handleAuthMeHttp(req, res, ROOT_DIR);
    return;
  }
  if (urlPath === '/api/auth/google') {
    void handleGoogleSignInHttp(req, res, ROOT_DIR);
    return;
  }
  if (urlPath === '/api/auth/logout') {
    handleLogoutHttp(req, res);
    return;
  }
  return next();
}

function pipeFileStream(
  res: ServerResponse,
  filePath: string,
  options?: { start: number; end: number }
) {
  const stream = options ? fs.createReadStream(filePath, options) : fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Internal Server Error');
    } else if (!res.writableEnded) {
      res.destroy();
    }
  });
  res.on('close', () => {
    if (!res.writableEnded) {
      stream.destroy();
    }
  });
  stream.pipe(res);
}

function serveAudioFile(req: IncomingMessage, res: ServerResponse, next: () => void) {
  const urlPath = (req.url || '').split('?')[0];
  if (!urlPath.startsWith('/audio/')) {
    return next();
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET, HEAD');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Method Not Allowed');
    return;
  }

  let relativePath: string;
  try {
    relativePath = decodeURIComponent(urlPath.slice('/audio/'.length));
  } catch {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Bad Request');
    return;
  }
  if (relativePath.includes('\0')) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Bad Request');
    return;
  }
  const fullPath = path.resolve(AUDIO_ROOT, relativePath);

  // Prevent directory traversal outside /audio
  if (!fullPath.startsWith(AUDIO_ROOT + path.sep)) {
    res.statusCode = 403;
    res.end('Forbidden');
    return;
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(fullPath);
    if (!stat.isFile()) {
      return next();
    }
  } catch {
    return next();
  }

  const ext = path.extname(fullPath).toLowerCase();
  const contentType =
    ext === '.mp3' ? 'audio/mpeg' : ext === '.json' ? 'application/json; charset=utf-8' : 'application/octet-stream';

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

  const range = req.headers.range;
  if (range && ext === '.mp3') {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (match && (match[1] || match[2])) {
      let start: number;
      let end: number;
      if (!match[1] && match[2]) {
        const suffix = parseInt(match[2], 10);
        if (suffix <= 0 || stat.size === 0) {
          res.statusCode = 416;
          res.setHeader('Content-Range', `bytes */${stat.size}`);
          res.end();
          return;
        }
        start = Math.max(0, stat.size - suffix);
        end = stat.size - 1;
      } else {
        start = parseInt(match[1], 10);
        end = match[2] ? Math.min(parseInt(match[2], 10), stat.size - 1) : stat.size - 1;
      }
      if (start >= stat.size || start > end) {
        res.statusCode = 416;
        res.setHeader('Content-Range', `bytes */${stat.size}`);
        res.end();
        return;
      }
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
      res.setHeader('Content-Length', String(end - start + 1));
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      pipeFileStream(res, fullPath, { start, end });
      return;
    }
  }

  res.statusCode = 200;
  res.setHeader('Content-Length', String(stat.size));
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  pipeFileStream(res, fullPath);
}

function localAudioPlugin(): Plugin {
  return {
    name: 'local-quran-audio-middleware',
    configureServer(server) {
      server.middlewares.use(serveApiRoutes);
      server.middlewares.use(serveAudioFile);
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveApiRoutes);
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
