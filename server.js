// Serves the page locally. The page itself talks straight to Torn and FF Scouter.
// No dependencies. Run:  node server.js   then open http://localhost:8787
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.argv[3] || process.env.PORT) || 8787;
const PUBLIC = path.resolve(__dirname, process.argv[2] || 'public'); // optional: node server.js docs 8788
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method !== 'GET') { res.writeHead(405).end(); return; }
  const file = path.normalize(path.join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(data);
  });
}).listen(PORT, '127.0.0.1', () => console.log('RW Target Finder: http://localhost:' + PORT));
