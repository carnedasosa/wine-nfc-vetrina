// Serve dist/ in locale con gli stessi header di Vercel. Solo moduli di Node: funziona senza npm install.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
require('./build.cjs');

const dist = path.join(root, 'dist');
const headers = Object.fromEntries(require('../vercel.json').headers[0].headers
  .filter(({ key }) => key !== 'Strict-Transport-Security').map(({ key, value }) => [key, value]));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8' };
const port = Number(process.env.PORT) || 4180;

http.createServer((req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { pathname = ''; }
  const file = path.join(dist, pathname === '/' ? 'index.html' : pathname);
  const found = file.startsWith(dist + path.sep) && fs.statSync(file, { throwIfNoEntry: false })?.isFile();
  if (!found) return res.writeHead(404, headers).end('Non trovato');
  res.writeHead(200, { ...headers, 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  return fs.createReadStream(file).pipe(res);
}).listen(port, '127.0.0.1', () => console.log('Demo: http://localhost:' + port));
