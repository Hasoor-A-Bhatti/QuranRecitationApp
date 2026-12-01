import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

function sendFile(req, res, filePath, isImmutable = false) {
  const stat = fs.statSync(filePath);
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
    const match = /bytes=(\d*)-(\d*)/.exec(range);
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
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
  }

  res.writeHead(200, { 'Content-Length': String(stat.size) });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/api/r2-audio') {
    handleR2AudioHttp(req, res, __dirname);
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
    const full = path.resolve(AUDIO_DIR, rel);
    if (full.startsWith(AUDIO_DIR + path.sep) && fs.existsSync(full) && fs.statSync(full).isFile()) {
      return sendFile(req, res, full, true);
    }
    res.writeHead(404);
    res.end('Audio file not found');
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
  const distFile = path.resolve(DIST_DIR, cleanRel);
  if (distFile.startsWith(DIST_DIR + path.sep) && fs.existsSync(distFile) && fs.statSync(distFile).isFile()) {
    const isHashed = cleanRel.startsWith('assets/');
    return sendFile(req, res, distFile, isHashed);
  }

  const indexHtml = path.join(DIST_DIR, 'index.html');
  if (fs.existsSync(indexHtml)) {
    return sendFile(req, res, indexHtml, false);
  }

  res.writeHead(404);
  res.end('Not found. Run "npm run build" first.');
});

server.listen(PORT, HOST, () => {
  console.log(`Qira'ah Quran Player listening at http://${HOST}:${PORT}`);
});
