// Lokāls testa serveris: rāda docs/ lapu un /api atbild ar īsto Code.gs loģiku (caur gas-shim).
const http = require('http');
const fs = require('fs');
const path = require('path');
const { makeGas } = require('./gas-shim');

const NAMES = ['Anna', 'Jānis', 'Līga', 'Mārtiņš', 'Ilze', 'Kārlis', 'Zane', 'Roberts', 'Elīna', 'Andris'];
const g = makeGas(NAMES, { 'Nosaukums': 'Ziemassvētku loterija', 'Budžets': '20 EUR' });
const DOCS = path.join(__dirname, '..', 'docs');
const PORT = Number(process.env.PORT || 8765);
const DELAY = Number(process.env.DELAY || 1500); // imitē Apps Script atbildes laiku

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api') {
    if (req.method === 'GET') {
      const out = g.ctx.doGet({ parameter: Object.fromEntries(url.searchParams) });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(out.body);
    }
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => setTimeout(() => {
      const out = g.ctx.doPost({ postData: { contents: body } });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(out.body);
    }, DELAY));
    return;
  }
  const file = path.join(DOCS, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname));
  if (!file.startsWith(DOCS) || !fs.existsSync(file)) { res.writeHead(404); return res.end('404'); }
  const type = file.endsWith('.html') ? 'text/html; charset=utf-8' : file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, () => console.log('Loterija: http://localhost:' + PORT));
