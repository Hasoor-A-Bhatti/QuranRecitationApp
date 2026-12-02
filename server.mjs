import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  handleAuthMeHttp,
  handleGoogleSignInHttp,
  handleLogoutHttp,
} from './lib/googleAuth.mjs';
import { handleR2AudioHttp } from './lib/r2Presign.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');
const AUDIO_DIR = path.join(__dirname, 'audio');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
};

function safeStatFile(filePath) {
  try {
    const stat = fs.statSync(filePath);
    return stat.isFile() ? stat : null;
  } catch {
    return null;
  }
}

function pipeFileStream(res, filePath, options) {
  const stream = options ? fs.createReadStream(filePath, options) : fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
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

function sendFile(req, res, filePath, stat, isImmutable = false) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  res.setHeader('Content-Type', contentType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader(
    'Cache-Control',
    isImmutable ? 'public, max-age=31536000, immutable' : 'public, max-age=300'
  );

  const range = req.headers.range;
  if (range && ext === '.mp3') {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (match && (match[1] || match[2])) {
      let start;
      let end;
      if (!match[1] && match[2]) {
        const suffix = parseInt(match[2], 10);
        if (suffix <= 0 || stat.size === 0) {
          res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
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
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Content-Length': String(end - start + 1),
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      pipeFileStream(res, filePath, { start, end });
      return;
    }
  }

  res.writeHead(200, { 'Content-Length': String(stat.size) });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  pipeFileStream(res, filePath);
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/api/r2-audio') {
    handleR2AudioHttp(req, res, __dirname);
    return;
  }
  if (urlPath === '/api/auth/me') {
    handleAuthMeHttp(req, res, __dirname);
    return;
  }
  if (urlPath === '/api/auth/google') {
    void handleGoogleSignInHttp(req, res, __dirname);
    return;
  }
  if (urlPath === '/api/auth/logout') {
    handleLogoutHttp(req, res);
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, {
      Allow: 'GET, HEAD',
      'Content-Type': 'text/plain; charset=utf-8',
    });
    res.end('Method Not Allowed');
    return;
  }

  if (urlPath.startsWith('/audio/')) {
    let rel;
    try {
      rel = decodeURIComponent(urlPath.slice('/audio/'.length));
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }
    if (rel.includes('\0')) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }
    const full = path.resolve(AUDIO_DIR, rel);
    const stat = full.startsWith(AUDIO_DIR + path.sep) ? safeStatFile(full) : null;
    if (stat) {
      return sendFile(req, res, full, stat, true);
    }
    res.writeHead(404);
    res.end(req.method === 'HEAD' ? undefined : 'Audio file not found');
    return;
  }

  let cleanRel;
  try {
    cleanRel = decodeURIComponent(urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, ''));
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }
  if (cleanRel.includes('\0')) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }
  const distFile = path.resolve(DIST_DIR, cleanRel);
  const distStat = distFile.startsWith(DIST_DIR + path.sep) ? safeStatFile(distFile) : null;
  if (distStat) {
    const isHashed = cleanRel.startsWith('assets/');
    return sendFile(req, res, distFile, distStat, isHashed);
  }

  // Never serve SPA index.html for missing API, data, asset, or icon endpoints
  if (
    urlPath.startsWith('/api/') ||
    urlPath.startsWith('/data/') ||
    urlPath.startsWith('/assets/') ||
    urlPath === '/favicon.ico'
  ) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(req.method === 'HEAD' ? undefined : 'Not found');
    return;
  }

  const indexHtml = path.join(DIST_DIR, 'index.html');
  const indexStat = safeStatFile(indexHtml);
  if (indexStat) {
    return sendFile(req, res, indexHtml, indexStat, false);
  }

  res.writeHead(404);
  res.end(req.method === 'HEAD' ? undefined : 'Not found. Run "npm run build" first.');
});

server.listen(PORT, HOST, () => {
  console.log(`Qira'ah Quran Player listening at http://${HOST}:${PORT}`);
});
