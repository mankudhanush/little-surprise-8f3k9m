#!/usr/bin/env node
/**
 * Minimal offline static HTTP server for the Birthday Drone Light Show.
 * Usage: node scripts/serve.js [port]
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_PORT = Number(process.argv[2] || process.env.PORT || 8000);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

const server = http.createServer((req, res) => {
  const cleanUrl = decodeURIComponent((req.url || '/').split('?')[0]);
  const rel = cleanUrl === '/' ? 'index.html' : cleanUrl.replace(/^\/+/, '');
  const full = path.resolve(ROOT, rel);

  if (!full.startsWith(ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  const ext = path.extname(full).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  fs.createReadStream(full).pipe(res);
});

function listenOn(port) {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      listenOn(port + 1);
    } else {
      console.error(err);
      process.exit(1);
    }
  });

  server.listen(port, '0.0.0.0', () => {
    const addr = server.address();
    console.log(`Server running at http://localhost:${addr.port}`);
    console.log(`Debug mode: http://localhost:${addr.port}/?debug=1`);
  });
}

listenOn(DEFAULT_PORT);
