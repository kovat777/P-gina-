// Uso: node render.js historia.json salida_sin_audio.mp4 [workers] [desde] [hasta]
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const RAIZ = __dirname;
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf', '.otf': 'font/otf', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png' };

function servidor() {
  return new Promise(res => {
    const s = http.createServer((req, rq) => {
      const f = path.join(RAIZ, decodeURIComponent(req.url.split('?')[0]));
      if (!f.startsWith(RAIZ) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rq.writeHead(404); return rq.end(); }
      rq.writeHead(200, { 'Content-Type': TIPOS[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(rq);
    });
    s.listen(0, '127.0.0.1', () => res(s));
  });
}

async function trabajador(puerto, data, desde, hasta, salida, W, H) {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-vsync'] });
  const p = await b.newPage({ viewport: { width: 400, height: 400 } });
  p.on('pageerror', e => console.error('ERROR pagina:', e.message));
  p.on('console', m => { if (m.type() === 'error') console.error('consola:', m.text()); });
  await p.goto(`http://127.0.0.1:${puerto}/pagina.html`);
  await p.waitForFunction(() => window.motorListo === true);
  await p.evaluate(async ([d, w, h]) => { await window.iniciar(d, w, h); }, [data, W, H]);
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(data.fps), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '25', '-pix_fmt', 'yuv420p', '-threads', '1', '-r', String(data.fps), salida], { stdio: ['pipe', 'inherit', 'inherit'] });
  const t0 = Date.now();
  for (let f = desde; f < hasta; f++) {
    const b64 = await p.evaluate((t) => { window.renderFrame(t); return document.getElementById('salida').toDataURL('image/jpeg', 0.9).split(',')[1]; }, f / data.fps);
    const buf = Buffer.from(b64, 'base64');
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    if ((f - desde) % 300 === 0 && f > desde) console.log(`  [${desde}-${hasta}] frame ${f - desde}/${hasta - desde} ${((Date.now() - t0) / (f - desde)).toFixed(0)} ms/frame`);
  }
  ff.stdin.end();
  await new Promise(r => ff.on('close', r));
  await b.close();
}

(async () => {
  const [, , jsonPath, salida, wArg, dArg, hArg] = process.argv;
  const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const W = data.W || 1080, H = data.H || 1920;
  const total = Math.round(data.total * data.fps);
  const desde = dArg ? parseInt(dArg) : 0, hasta = hArg ? parseInt(hArg) : total;
  const N = parseInt(wArg || '4');
  const s = await servidor();
  const puerto = s.address().port;
  const tmp = fs.mkdtempSync(path.join(process.env.TMP_RENDER || '/tmp', 'seg3d_'));
  const paso = Math.ceil((hasta - desde) / N);
  const segs = [];
  const tareas = [];
  for (let k = 0; k < N; k++) {
    const a = desde + k * paso, z = Math.min(hasta, a + paso);
    if (a >= z) break;
    const seg = path.join(tmp, `s${k}.mp4`); segs.push(seg);
    tareas.push(trabajador(puerto, data, a, z, seg, W, H));
  }
  const t0 = Date.now();
  await Promise.all(tareas);
  fs.writeFileSync(path.join(tmp, 'lista.txt'), segs.map(x => `file '${x}'`).join('\n'));
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(tmp, 'lista.txt'), '-c', 'copy', salida]);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`video listo en ${((Date.now() - t0) / 1000).toFixed(0)}s: ${salida}`);
  s.close();
})();
