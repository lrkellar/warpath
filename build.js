// Bundles public/ into one self-contained page: docs/index.html
// (send that file to someone, or point GitHub Pages at the docs folder).
'use strict';
const fs = require('fs');
const path = require('path');
const pub = path.join(__dirname, 'public');
let html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, src) =>
  '<script>\n' + fs.readFileSync(path.join(pub, src), 'utf8').replace(/<\/script/g, '<\\/script') + '\n</script>');
fs.mkdirSync(path.join(__dirname, 'docs'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'docs', 'index.html'), html);
// Also at the repo root, so the site works whichever folder GitHub Pages is pointed at.
fs.writeFileSync(path.join(__dirname, 'index.html'), html);
console.log('docs/index.html', (html.length / 1024).toFixed(0) + ' KB');
