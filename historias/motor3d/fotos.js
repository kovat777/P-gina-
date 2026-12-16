// Uso: node fotos.js historia.json salida_prefijo t1 t2 ...  -> PNGs a mitad de resolución
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const RAIZ = __dirname; const T = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf', '.otf': 'font/otf', '.jpg': 'image/jpeg', '.png': 'image/png' };
(async () => {
  const [, , j, pref, ...ts] = process.argv; const data = JSON.parse(fs.readFileSync(j, 'utf8'));
  const s = http.createServer((q, r) => { const f = path.join(RAIZ, decodeURIComponent(q.url)); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(0);
  await new Promise(r => s.on('listening', r));
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage(); p.on('pageerror', e => console.error('ERR', e.message));
  await p.goto(`http://127.0.0.1:${s.address().port}/pagina.html`); await p.waitForFunction(() => window.motorListo);
  await p.evaluate(async d => { await window.iniciar(d, 1080, 1920); }, data);
  for (const t of ts) { const b64 = await p.evaluate(t => { window.renderFrame(t); const c = document.createElement('canvas'); c.width = 360; c.height = 640; c.getContext('2d').drawImage(document.getElementById('salida'), 0, 0, 360, 640); return c.toDataURL('image/png').split(',')[1]; }, parseFloat(t)); fs.writeFileSync(`${pref}_${t}.png`, Buffer.from(b64, 'base64')); }
  await b.close(); s.close();
})();
