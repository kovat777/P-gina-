// Motor 3D de historias: personajes que actúan lo que cuenta la narración.
// Todo es determinista: renderFrame(t) dibuja exactamente el instante t.
import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { crearTitanic, hundirTitanic, lucesTitanic, crearIceberg, crearBote } from './titanic.js';
let composer = null, AGUA_TEX = null, bloom = null;

let W = 1080, H = 1920;
let renderer, scene, camera, out2d, ctx, glCanvas;
let DATA = null;          // historia completa (JSON)
let escenaActual = -1;
let mundo = null;         // objetos de la escena actual
let mundo_relleno = null;
const IMGS = {};          // fotos para stickers (img:archivo)

// ------------------------------------------------------------ utilidades
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a, b, k) => a + (b - a) * k;
const easeIO = x => { x = clamp(x); return x * x * (3 - 2 * x); };
const easeOut = x => { x = clamp(x); return 1 - Math.pow(1 - x, 3); };
const easeBack = x => { x = clamp(x); const s = 1.7; x -= 1; return x * x * ((s + 1) * x + s) + 1; };
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const col = c => new THREE.Color(c);
const matCache = {};
function mat(c, opts = {}) {
  const k = c + JSON.stringify(opts);
  if (!matCache[k]) matCache[k] = new THREE.MeshStandardMaterial({ color: col(c), roughness: opts.r ?? 0.75, metalness: opts.m ?? 0, emissive: col(opts.e ?? '#000000'), emissiveIntensity: opts.ei ?? 1, transparent: !!opts.t, opacity: opts.o ?? 1 });
  return matCache[k];
}
const boxGeo = new THREE.BoxGeometry(1, 1, 1);
function caja(w, h, d, c, opts) { const m = new THREE.Mesh(boxGeo, mat(c, opts)); m.scale.set(w, h, d); m.castShadow = true; m.receiveShadow = true; return m; }
function en(obj, x, y, z) { obj.position.set(x, y, z); return obj; }
function esfera(r, c, opts, seg = 18) { const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.round(seg * 0.7)), mat(c, opts)); m.castShadow = true; return m; }
function cilindro(r1, r2, h, c, opts, seg = 16) { const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat(c, opts)); m.castShadow = true; m.receiveShadow = true; return m; }
function cono(r, h, c, opts, seg = 16) { const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), mat(c, opts)); m.castShadow = true; return m; }

// textura de texto (para pizarras, carteles, pantallas)
function texturaTexto(lineas, opts = {}) {
  const c = document.createElement('canvas'); c.width = opts.w || 1024; c.height = opts.h || 640;
  const g = c.getContext('2d');
  g.fillStyle = opts.fondo || '#1f3b2c'; g.fillRect(0, 0, c.width, c.height);
  if (opts.borde) { g.strokeStyle = opts.borde; g.lineWidth = 24; g.strokeRect(12, 12, c.width - 24, c.height - 24); }
  g.fillStyle = opts.color || '#f5f5f0'; g.textAlign = 'center'; g.textBaseline = 'middle';
  let tam = opts.tam || 110;
  const ls = Array.isArray(lineas) ? lineas : envolver(g, lineas, tam, c.width - 120, opts.fuente || 'InterBlack');
  g.font = `${tam}px ${opts.fuente || 'InterBlack'}`;
  const alto = ls.length * tam * 1.15;
  ls.forEach((l, i) => g.fillText(l, c.width / 2, c.height / 2 - alto / 2 + tam * 0.58 + i * tam * 1.15));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function envolver(g, s, tam, ancho, fuente) {
  g.font = `${tam}px ${fuente}`;
  const ps = String(s).split(' '); const ls = []; let act = '';
  for (const p of ps) { const pr = (act + ' ' + p).trim(); if (g.measureText(pr).width <= ancho || !act) act = pr; else { ls.push(act); act = p; } }
  if (act) ls.push(act); return ls;
}

// ------------------------------------------------------------ personajes
// Personaje de bloques con cabeza grande, cara expresiva y articulaciones.
function crearPersonaje(def) {
  const piel = def.piel || '#f1c27d', ropa = def.ropa || '#f2c230', pant = def.pantalon || '#2b2d42';
  const pelo = def.pelo || '#2a1a10', estilo = def.estilo || 'corto';
  const g = new THREE.Group();
  const cuerpo = new THREE.Group(); g.add(cuerpo);
  // piernas
  const piernas = [];
  for (const s of [-1, 1]) {
    const p = new THREE.Group(); en(p, s * 0.2, 0.72, 0);
    const pierna = caja(0.3, 0.62, 0.32, pant); en(pierna, 0, -0.31, 0); p.add(pierna);
    const zap = caja(0.34, 0.14, 0.42, def.zapatos || '#f4f4f4'); en(zap, 0, -0.65, 0.05); p.add(zap);
    cuerpo.add(p); piernas.push(p);
  }
  // torso
  const torso = new THREE.Group(); en(torso, 0, 0.72, 0); cuerpo.add(torso);
  if (def.vestido) {
    const v = cilindro(0.38, 0.62, 0.75, ropa); en(v, 0, 0.15, 0); torso.add(v);
    const t2 = caja(0.78, 0.5, 0.48, ropa); en(t2, 0, 0.55, 0); torso.add(t2);
  } else {
    const t = caja(0.86, 0.88, 0.52, ropa); en(t, 0, 0.42, 0); torso.add(t);
    // detalles de sudadera
    const c1 = caja(0.05, 0.28, 0.02, '#ffffff', { o: 0.85, t: true }); en(c1, -0.1, 0.55, 0.27); torso.add(c1);
    const c2 = caja(0.05, 0.28, 0.02, '#ffffff', { o: 0.85, t: true }); en(c2, 0.1, 0.55, 0.27); torso.add(c2);
  }
  // brazos
  const brazos = [];
  for (const s of [-1, 1]) {
    const b = new THREE.Group(); en(b, s * 0.55, 1.22, 0);
    const brazo = caja(0.24, 0.72, 0.26, ropa); en(brazo, 0, -0.33, 0); b.add(brazo);
    const mano = caja(0.22, 0.2, 0.24, piel); en(mano, 0, -0.76, 0); b.add(mano);
    torso.add(b); b.position.y -= 0.72; brazos.push(b);
  }
  // cabeza
  const cuello = new THREE.Group(); en(cuello, 0, 0.9, 0); torso.add(cuello);
  { const nk = caja(0.36, 0.14, 0.3, piel); en(nk, 0, 0.86, 0); torso.add(nk); }
  const cab = new THREE.Group(); cuello.add(cab);
  const cabeza = caja(1.02, 0.98, 0.9, piel); en(cabeza, 0, 0.5, 0); cab.add(cabeza);
  // orejas
  for (const s of [-1, 1]) { const o = caja(0.1, 0.22, 0.16, piel); en(o, s * 0.55, 0.48, 0); cab.add(o); }
  // pelo
  const P = (w, h, d, x, y, z) => { const m = caja(w, h, d, pelo); en(m, x, y, z); cab.add(m); return m; };
  if (estilo === 'corto' || estilo === 'rizado') {
    P(1.08, 0.24, 0.96, 0, 1.02, -0.02);
    P(1.08, 0.5, 0.2, 0, 0.82, -0.42);
    if (estilo === 'rizado') { const r = rng(7); for (let i = 0; i < 9; i++) P(0.24, 0.2, 0.24, -0.4 + (i % 3) * 0.4 + r() * 0.05, 1.2 + r() * 0.06, -0.3 + Math.floor(i / 3) * 0.3); }
    else { P(0.34, 0.14, 0.16, -0.28, 0.96, 0.45); P(0.3, 0.12, 0.16, 0.12, 0.98, 0.45); }
  } else if (estilo === 'largo') {
    P(1.1, 0.24, 1.0, 0, 1.02, -0.02);
    P(1.12, 1.25, 0.24, 0, 0.45, -0.46);
    P(0.16, 1.0, 0.7, -0.56, 0.55, -0.1); P(0.16, 1.0, 0.7, 0.56, 0.55, -0.1);
    P(0.7, 0.16, 0.14, -0.18, 0.95, 0.45);
  } else if (estilo === 'coleta') {
    P(1.08, 0.24, 0.96, 0, 1.02, -0.02); P(1.08, 0.5, 0.2, 0, 0.82, -0.42);
    P(0.34, 0.34, 0.34, 0, 0.95, -0.66); P(0.24, 0.5, 0.24, 0, 0.6, -0.72);
  } else if (estilo === 'gorra') {
    P(1.08, 0.2, 0.96, 0, 0.95, -0.02);
    const g1 = caja(1.12, 0.26, 1.0, def.gorra || '#c0392b'); en(g1, 0, 1.12, -0.02); cab.add(g1);
    const v = caja(1.0, 0.06, 0.46, def.gorra || '#c0392b'); en(v, 0, 1.0, 0.62); cab.add(v);
  } else if (estilo === 'calvo') {
    P(0.12, 0.3, 0.6, -0.54, 0.6, -0.1); P(0.12, 0.3, 0.6, 0.54, 0.6, -0.1);
  } else if (estilo === 'canoso') {
    P(0.14, 0.4, 0.7, -0.55, 0.62, -0.1); P(0.14, 0.4, 0.7, 0.55, 0.62, -0.1); P(1.08, 0.3, 0.2, 0, 0.75, -0.44);
  } else if (estilo === 'casco') {
    const k = caja(1.14, 0.42, 1.04, def.gorra || '#7f8c8d', { m: 0.5, r: 0.4 }); en(k, 0, 1.07, -0.02); cab.add(k);
  } else if (estilo === 'corona') {
    P(1.08, 0.24, 0.96, 0, 1.02, -0.02); P(1.08, 0.5, 0.2, 0, 0.82, -0.42);
    const k = caja(0.9, 0.22, 0.8, '#f5c518', { m: 0.6, r: 0.3 }); en(k, 0, 1.25, 0); cab.add(k);
    for (const x of [-0.35, 0, 0.35]) { const p = caja(0.14, 0.2, 0.14, '#f5c518', { m: 0.6, r: 0.3 }); en(p, x, 1.45, 0.3); cab.add(p); }
  } else if (estilo === 'turbante') {
    const k = caja(1.14, 0.4, 1.04, def.gorra || '#ecf0f1'); en(k, 0, 1.1, -0.02); cab.add(k);
  }
  if (def.barba) { const b = caja(0.9, 0.34, 0.12, pelo); en(b, 0, 0.14, 0.46); cab.add(b); }
  if (def.lentes) {
    for (const s of [-1, 1]) { const l = caja(0.32, 0.26, 0.04, '#111111'); en(l, s * 0.24, 0.6, 0.47); cab.add(l); const li = caja(0.24, 0.18, 0.02, '#9fd3ff', { e: '#335577', ei: 0.3 }); en(li, s * 0.24, 0.6, 0.49); cab.add(li); }
    const pu = caja(0.18, 0.05, 0.04, '#111111'); en(pu, 0, 0.62, 0.48); cab.add(pu);
  }
  // cara
  const ojos = [], pupilas = [], cejas = [];
  for (const s of [-1, 1]) {
    const o = caja(0.24, 0.26, 0.04, '#ffffff', { r: 0.3 }); en(o, s * 0.24, 0.58, 0.46); cab.add(o); ojos.push(o);
    const p = caja(0.12, 0.17, 0.03, '#141414', { r: 0.3 }); en(p, s * 0.24, 0.57, 0.485); cab.add(p); pupilas.push(p);
    const br = caja(0.05, 0.05, 0.02, '#ffffff'); en(br, s * 0.24 + 0.03, 0.62, 0.5); cab.add(br); p.userData.brillo = br;
    const c = caja(0.3, 0.07, 0.05, def.cejas || pelo); en(c, s * 0.24, 0.8, 0.46); cab.add(c); cejas.push(c);
  }
  const nariz = caja(0.12, 0.14, 0.1, piel); en(nariz, 0, 0.44, 0.48); cab.add(nariz);
  const boca = caja(0.3, 0.06, 0.04, '#3a1414'); en(boca, 0, 0.24, 0.46); cab.add(boca);
  const dientes = caja(0.24, 0.05, 0.02, '#ffffff'); en(dientes, 0, 0.27, 0.475); cab.add(dientes); dientes.visible = false;
  const mejillas = [];
  for (const s of [-1, 1]) { const m = caja(0.14, 0.07, 0.02, '#ff7a8a', { t: true, o: 0.0 }); en(m, s * 0.34, 0.38, 0.46); cab.add(m); mejillas.push(m); }
  // sombra suave
  const sombra = new THREE.Mesh(new THREE.CircleGeometry(0.6, 24), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }));
  sombra.rotation.x = -Math.PI / 2; sombra.position.y = 0.01; g.add(sombra);
  g.userData = { cuerpo, torso, piernas, brazos, cuello, cab, ojos, pupilas, cejas, boca, dientes, mejillas, sombra, def };
  return g;
}

// pone una postura base y aplica la acción
function posar(p, est, t, tg, habla) {
  const u = p.userData;
  // reset
  u.cuerpo.position.set(0, 0, 0); u.cuerpo.rotation.set(0, 0, 0);
  u.torso.rotation.set(0, 0, 0); u.cuello.rotation.set(0, 0, 0);
  u.brazos.forEach(b => b.rotation.set(0, 0, 0)); u.piernas.forEach(l => l.rotation.set(0, 0, 0));
  u.brazos[0].rotation.z = -0.08; u.brazos[1].rotation.z = 0.08;
  const sem = (u.def.semilla || 1);
  // respiración / idle
  const resp = Math.sin(tg * 2.2 + sem) * 0.02;
  u.torso.scale.y = 1 + resp; u.cuello.rotation.z = Math.sin(tg * 0.9 + sem) * 0.04; u.cuello.rotation.y = Math.sin(tg * 0.6 + sem) * 0.08;
  let expr = est.expr || 'neutral';
  const a = est.accion, k = est.k, tau = est.tau;
  const cam = (fase, amp) => Math.sin(fase) * amp;
  switch (a) {
    case 'camina': case 'corre': {
      const v = a === 'corre' ? 13 : 8.5, amp = a === 'corre' ? 0.9 : 0.55;
      const f = tau * v * (est.mov ? 1 : 0);
      u.piernas[0].rotation.x = cam(f, amp); u.piernas[1].rotation.x = -cam(f, amp);
      u.brazos[0].rotation.x = -cam(f, amp * 0.9); u.brazos[1].rotation.x = cam(f, amp * 0.9);
      u.cuerpo.position.y = Math.abs(Math.sin(f)) * (a === 'corre' ? 0.14 : 0.06);
      if (a === 'corre') u.torso.rotation.x = 0.18;
      if (!est.mov) { u.piernas.forEach(l => l.rotation.x *= 0); u.brazos.forEach(b => b.rotation.x = 0); }
      break;
    }
    case 'saluda': {
      u.brazos[1].rotation.z = 2.6 + Math.sin(tau * 9) * 0.35; u.cuello.rotation.z += 0.08; expr = est.expr || 'feliz'; break;
    }
    case 'señala': { u.brazos[1].rotation.x = -1.45; u.brazos[1].rotation.z = 0.25; break; }
    case 'señala_arriba': { u.brazos[1].rotation.z = 2.9; expr = est.expr || 'sorprendido'; break; }
    case 'salta': { const f = (tau * 2.2) % 1; u.cuerpo.position.y = Math.sin(f * Math.PI) * 0.7; u.brazos[0].rotation.z = -0.6; u.brazos[1].rotation.z = 0.6; expr = est.expr || 'feliz'; break; }
    case 'celebra': { const f = (tau * 2.4) % 1; u.cuerpo.position.y = Math.sin(f * Math.PI) * 0.45; u.brazos[0].rotation.z = -2.7 + Math.sin(tau * 10) * 0.2; u.brazos[1].rotation.z = 2.7 - Math.sin(tau * 10) * 0.2; expr = 'feliz'; break; }
    case 'triste': { u.cuello.rotation.x = 0.35; u.torso.rotation.x = 0.12; u.brazos.forEach(b => b.rotation.z *= 0.3); expr = 'triste'; break; }
    case 'llora': { u.cuello.rotation.x = 0.3 + Math.sin(tau * 12) * 0.03; u.brazos[0].rotation.x = -2.2; u.brazos[1].rotation.x = -2.2; u.brazos[0].rotation.z = 0.35; u.brazos[1].rotation.z = -0.35; expr = 'triste'; break; }
    case 'sorprendido': { u.cuerpo.position.y = Math.max(0, Math.sin(clamp(tau / 0.35) * Math.PI)) * 0.2; u.brazos[0].rotation.z = -0.9; u.brazos[1].rotation.z = 0.9; u.cuello.rotation.x = -0.12; expr = 'sorprendido'; break; }
    case 'asustado': { u.brazos[0].rotation.x = -1.9; u.brazos[1].rotation.x = -1.9; u.cuerpo.position.x = Math.sin(tau * 40) * 0.02; expr = 'sorprendido'; break; }
    case 'enojado': { u.brazos[0].rotation.z = -0.5 + Math.sin(tau * 14) * 0.25; u.brazos[1].rotation.z = 0.5 - Math.sin(tau * 14) * 0.25; u.brazos[0].rotation.x = -0.6; u.brazos[1].rotation.x = -0.6; u.torso.rotation.x = 0.1; expr = 'enojado'; break; }
    case 'piensa': { u.brazos[1].rotation.x = -2.3; u.brazos[1].rotation.z = -0.55; u.cuello.rotation.z = 0.15; u.cuello.rotation.x = -0.1; u.brazos[0].rotation.x = -0.9; u.brazos[0].rotation.z = 0.55; expr = 'piensa'; break; }
    case 'abraza': { const kk = easeOut(tau / 0.6); u.brazos[0].rotation.x = -1.4 * kk; u.brazos[1].rotation.x = -1.4 * kk; u.brazos[0].rotation.z = 0.55 * kk; u.brazos[1].rotation.z = -0.55 * kk; u.cuello.rotation.z = 0.12; expr = est.expr || 'enamorado'; break; }
    case 'enamorado': { u.cuerpo.position.y = Math.abs(Math.sin(tau * 3)) * 0.06; u.brazos[0].rotation.x = -0.4; u.brazos[1].rotation.x = -0.4; u.brazos[0].rotation.z = 0.3; u.brazos[1].rotation.z = -0.3; expr = 'enamorado'; break; }
    case 'sienta': { u.cuerpo.position.y = -0.35; u.piernas[0].rotation.x = -1.5; u.piernas[1].rotation.x = -1.5; u.cuerpo.position.z = 0.15; break; }
    case 'escribe': { u.cuerpo.position.y = -0.35; u.piernas[0].rotation.x = -1.5; u.piernas[1].rotation.x = -1.5; u.brazos[0].rotation.x = -1.2 + Math.sin(tau * 18) * 0.12; u.brazos[1].rotation.x = -1.2 + Math.cos(tau * 17) * 0.12; u.cuello.rotation.x = 0.15; expr = est.expr || 'concentrado'; break; }
    case 'cae': { const kk = easeOut(tau / 0.7); u.cuerpo.rotation.x = -1.45 * kk; u.cuerpo.position.y = 0.25 * kk; u.cuerpo.position.z = -0.5 * kk; expr = 'sorprendido'; break; }
    case 'duerme': { u.cuerpo.rotation.z = Math.PI / 2; u.cuerpo.position.y = 0.32; u.cuerpo.position.x = 0.8; expr = 'dormido'; break; }
    case 'baila': { u.cuerpo.position.y = Math.abs(Math.sin(tau * 6)) * 0.15; u.torso.rotation.z = Math.sin(tau * 6) * 0.15; u.brazos[0].rotation.z = -1.5 + Math.sin(tau * 6) * 0.8; u.brazos[1].rotation.z = 1.5 + Math.sin(tau * 6 + 1) * 0.8; u.piernas[0].rotation.x = Math.sin(tau * 6) * 0.4; u.piernas[1].rotation.x = -Math.sin(tau * 6) * 0.4; expr = 'feliz'; break; }
    case 'inquieto': { u.cuerpo.position.x = Math.sin(tau * 7) * 0.12; u.cuello.rotation.y = Math.sin(tau * 5) * 0.5; u.brazos[0].rotation.x = Math.sin(tau * 9) * 0.8; u.brazos[1].rotation.x = Math.cos(tau * 8) * 0.8; u.piernas[0].rotation.x = Math.sin(tau * 10) * 0.25; expr = est.expr || 'feliz'; break; }
    case 'distraido': { u.cuello.rotation.y = Math.sin(tau * 1.3) * 0.8; u.cuello.rotation.x = -0.25; expr = 'piensa'; break; }
    case 'aplaude': { const s = Math.abs(Math.sin(tau * 9)); u.brazos[0].rotation.x = -1.3; u.brazos[1].rotation.x = -1.3; u.brazos[0].rotation.z = 0.2 + s * 0.4; u.brazos[1].rotation.z = -0.2 - s * 0.4; expr = 'feliz'; break; }
    case 'empuja': { u.torso.rotation.x = 0.3; u.brazos[0].rotation.x = -1.5; u.brazos[1].rotation.x = -1.5; u.piernas[0].rotation.x = 0.4; u.piernas[1].rotation.x = -0.4; expr = 'enojado'; break; }
    case 'carga': { u.brazos[0].rotation.x = -1.1; u.brazos[1].rotation.x = -1.1; u.brazos[0].rotation.z = 0.25; u.brazos[1].rotation.z = -0.25; break; }
    case 'reza': { u.cuello.rotation.x = 0.3; u.brazos[0].rotation.x = -1.5; u.brazos[1].rotation.x = -1.5; u.brazos[0].rotation.z = 0.5; u.brazos[1].rotation.z = -0.5; expr = 'dormido'; break; }
    case 'habla': default: {
      if (habla > 0.05) { u.brazos[1].rotation.x = -0.5 - Math.sin(tg * 3.1 + sem) * 0.35; u.brazos[1].rotation.z = 0.25; u.brazos[0].rotation.x = -0.25 - Math.sin(tg * 2.3 + sem) * 0.25; }
      break;
    }
  }
  // cara
  const ex = { neutral: [0, 0, 0], feliz: [0.04, 0, 0.2], triste: [-0.02, 0.35, -0.2], sorprendido: [0.1, 0, 0], enojado: [-0.04, -0.4, 0], piensa: [0.03, 0.2, 0], enamorado: [0.04, 0, 0.2], concentrado: [-0.03, -0.15, 0], dormido: [0, 0, 0] }[expr] || [0, 0, 0];
  u.cejas.forEach((c, i) => { const s = i === 0 ? -1 : 1; c.position.y = 0.8 + ex[0]; c.rotation.z = s * ex[1]; });
  // parpadeo
  const per = 3.3 + (sem % 3) * 0.7; const fb = (tg + sem * 1.7) % per; let abre = fb < 0.12 ? Math.abs(fb - 0.06) / 0.06 : 1;
  if (expr === 'dormido') abre = 0.08;
  if (expr === 'sorprendido') abre = Math.max(abre, 1) * 1.15;
  if (expr === 'feliz' && abre > 0.9) abre = 0.75;
  u.ojos.forEach(o => o.scale.y = 0.26 * abre + 0.01);
  const mirX = est.mirX || 0;
  u.pupilas.forEach((p, i) => { p.scale.y = 0.17 * abre + 0.005; p.position.x = (i === 0 ? -0.24 : 0.24) + mirX * 0.05; p.userData.brillo.visible = abre > 0.5; p.userData.brillo.position.x = p.position.x + 0.03; p.userData.brillo.position.y = 0.57 + 0.04 * abre; });
  const enam = expr === 'enamorado';
  u.pupilas.forEach(p => { p.material = enam ? mat('#ff3b6b') : mat('#141414', { r: 0.3 }); });
  u.mejillas.forEach(m => m.material.opacity = (enam || expr === 'feliz') ? 0.85 : 0.0);
  // boca: hablar manda
  let bh = 0.06, bw = 0.3, dv = false;
  if (expr === 'feliz' || enam) { bh = 0.1; bw = 0.4; dv = true; }
  if (expr === 'sorprendido') { bh = 0.24; bw = 0.22; }
  if (expr === 'triste') { bh = 0.05; bw = 0.24; }
  if (expr === 'enojado') { bh = 0.08; bw = 0.34; dv = true; }
  if (habla > 0.02) { bh = 0.06 + habla * 0.26; bw = 0.3 + habla * 0.06; dv = habla > 0.3; }
  u.boca.scale.set(bw, bh, 0.04); u.boca.position.y = 0.24 - (bh - 0.06) * 0.35; u.dientes.visible = dv; u.dientes.position.y = u.boca.position.y + bh / 2 - 0.03;
}

// ------------------------------------------------------------ props
function crearProp(nombre, op) {
  const g = new THREE.Group();
  const A = op.color || '#e74c3c';
  const add = (m, x, y, z) => { en(m, x, y, z); g.add(m); return m; };
  switch (nombre) {
    case 'arbol': add(caja(0.35, 1.4, 0.35, '#7a4a24'), 0, 0.7, 0); add(caja(1.6, 1.3, 1.6, op.color || '#3fa34d'), 0, 1.9, 0); add(caja(1.1, 0.8, 1.1, op.color || '#56c25f'), 0, 2.8, 0); break;
    case 'palmera': { add(caja(0.28, 3, 0.28, '#8d6a3f'), 0, 1.5, 0); for (let i = 0; i < 5; i++) { const h = caja(1.6, 0.08, 0.42, '#2e9e48'); h.position.set(Math.cos(i * 1.26) * 0.7, 3.0, Math.sin(i * 1.26) * 0.7); h.rotation.y = -i * 1.26; h.rotation.z = -0.35; g.add(h); } break; }
    case 'banco': add(caja(2, 0.12, 0.6, '#9b6a3c'), 0, 0.55, 0); add(caja(2, 0.5, 0.1, '#9b6a3c'), 0, 0.85, -0.28); add(caja(0.1, 0.55, 0.5, '#333'), -0.85, 0.27, 0); add(caja(0.1, 0.55, 0.5, '#333'), 0.85, 0.27, 0); break;
    case 'casa': add(caja(2.4, 1.8, 2, op.color || '#f0e2c8'), 0, 0.9, 0); { const t = cono(1.9, 1.2, '#b5443a', {}, 4); t.rotation.y = Math.PI / 4; add(t, 0, 2.4, 0); } add(caja(0.5, 0.9, 0.05, '#6b4226'), 0, 0.45, 1.01); add(caja(0.5, 0.45, 0.05, '#8fd3ff', { e: '#ffd27a', ei: 0.4 }), -0.7, 1.1, 1.01); add(caja(0.5, 0.45, 0.05, '#8fd3ff', { e: '#ffd27a', ei: 0.4 }), 0.7, 1.1, 1.01); break;
    case 'casa_colonial': add(caja(3, 2.2, 1.6, op.color || '#f4d35e'), 0, 1.1, 0); add(caja(3.2, 0.2, 1.8, '#c0392b'), 0, 2.3, 0); for (const x of [-1, 0, 1]) { add(caja(0.55, 1.1, 0.06, '#2e86de'), x, 1.0, 0.81); add(caja(0.65, 0.08, 0.1, '#ffffff'), x, 1.6, 0.83); } break;
    case 'edificio': { const h = op.alto || 5; add(caja(2, h, 2, op.color || '#3d4a6b'), 0, h / 2, 0); const r = rng(op.semilla || 3); for (let y = 0.6; y < h - 0.3; y += 0.7) for (let x = -0.6; x <= 0.61; x += 0.6) if (r() > 0.35) add(caja(0.32, 0.4, 0.04, '#ffe28a', { e: '#ffcf4a', ei: 0.9 }), x, y, 1.01); break; }
    case 'titanic': return crearTitanic(op);
    case 'bote': return crearBote(op);
    case 'barco': {
      const casco = add(caja(5, 0.9, 1.3, '#1d1d24'), 0, 0.45, 0); add(caja(5, 0.25, 1.32, '#8e1d1d'), 0, 0.05, 0);
      add(caja(3.6, 0.6, 1.1, '#f4f1e8'), 0, 1.2, 0); add(caja(2.4, 0.45, 0.9, '#f4f1e8'), -0.2, 1.7, 0);
      for (const x of [-1.2, -0.4, 0.4, 1.2]) { add(caja(0.34, 0.9, 0.34, '#e8a13a'), x, 2.3, 0); add(caja(0.36, 0.15, 0.36, '#1d1d24'), x, 2.8, 0); }
      for (let x = -1.6; x <= 1.6; x += 0.32) add(caja(0.12, 0.12, 0.02, '#ffe9a8', { e: '#ffd36b', ei: 1 }), x, 1.25, 0.56);
      add(caja(0.6, 0.5, 1.0, '#1d1d24'), 2.6, 0.55, 0); break;
    }
    case 'velero': {
      add(caja(4.2, 0.9, 1.4, '#6b3e1f'), 0, 0.45, 0); add(caja(1.2, 0.7, 1.4, '#5a3216'), -1.6, 1.2, 0); add(caja(0.9, 0.4, 1.2, '#5a3216'), 1.9, 1.0, 0);
      for (const [x, h] of [[-0.9, 3.6], [0.6, 4.2]]) { add(caja(0.14, h, 0.14, '#3b2412'), x, 0.9 + h / 2, 0); add(caja(1.3, h * 0.5, 0.05, op.vela || '#f3ead2'), x, 1.5 + h * 0.42, 0.12); add(caja(0.95, h * 0.28, 0.05, op.vela || '#f3ead2'), x, 1.5 + h * 0.8, 0.12); }
      add(caja(0.02, 0.4, 0.6, op.pirata ? '#111111' : '#c0392b'), 0.65, 5.3, 0.3); break;
    }
    case 'cupula': {
      add(cilindro(2.2, 2.2, 2.2, '#2f6fb3', {}, 8), 0, 1.1, 0);
      add(cilindro(1.2, 1.2, 0.8, '#e8e2d0'), 0, 2.6, 0);
      const d = esfera(1.25, '#f2c230', { m: 0.7, r: 0.25 }, 24); d.scale.y = 1.05; add(d, 0, 3.0, 0); add(caja(0.08, 0.6, 0.08, '#f2c230'), 0, 4.5, 0); break;
    }
    case 'iceberg': if (!op.simple) return crearIceberg(op); add(caja(2.2, 2.6, 1.8, '#e8f6ff', { r: 0.4 }), 0, 1.3, 0); add(caja(1.2, 1.4, 1.2, '#ffffff'), 0.5, 3.1, 0.2); add(caja(1.4, 1.0, 1.3, '#d6efff'), -0.8, 2.6, -0.2); break;
    case 'cohete': add(cilindro(0.5, 0.5, 3, '#f4f4f4'), 0, 1.8, 0); add(cono(0.5, 1, A), 0, 3.8, 0); for (let i = 0; i < 4; i++) { const a = caja(0.08, 0.8, 0.7, A); a.position.set(Math.cos(i * Math.PI / 2) * 0.55, 0.7, Math.sin(i * Math.PI / 2) * 0.55); a.rotation.y = -i * Math.PI / 2; g.add(a); } add(cilindro(0.18, 0.18, 0.05, '#7fd4ff', { e: '#2b6b99' }), 0, 2.6, 0.5).rotation.x = Math.PI / 2; break;
    case 'auto': add(caja(2.2, 0.6, 1.1, A), 0, 0.6, 0); add(caja(1.2, 0.5, 1.0, A), -0.1, 1.15, 0); add(caja(1.1, 0.38, 1.02, '#9fd8ff'), -0.1, 1.15, 0); for (const x of [-0.7, 0.7]) for (const z of [-0.55, 0.55]) { const r = cilindro(0.3, 0.3, 0.2, '#111'); r.rotation.x = Math.PI / 2; add(r, x, 0.3, z); } break;
    case 'mesa': add(caja(2, 0.12, 1.1, '#8b5a2b'), 0, 0.9, 0); for (const x of [-0.9, 0.9]) for (const z of [-0.45, 0.45]) add(caja(0.1, 0.9, 0.1, '#6b4422'), x, 0.45, z); break;
    case 'silla': add(caja(0.7, 0.1, 0.7, '#8b5a2b'), 0, 0.5, 0); add(caja(0.7, 0.8, 0.1, '#8b5a2b'), 0, 0.9, -0.3); for (const x of [-0.3, 0.3]) for (const z of [-0.3, 0.3]) add(caja(0.08, 0.5, 0.08, '#6b4422'), x, 0.25, z); break;
    case 'laptop': { add(caja(0.9, 0.05, 0.6, '#bfc5cc', { m: 0.6, r: 0.3 }), 0, 0, 0); const p = add(caja(0.9, 0.6, 0.04, '#2a2e35'), 0, 0.3, -0.3); p.rotation.x = -0.25; add(caja(0.8, 0.5, 0.02, '#5ab0ff', { e: '#3c8fe0', ei: 0.8 }), 0, 0.3, -0.27).rotation.x = -0.25; break; }
    case 'telefono': add(caja(0.35, 0.65, 0.05, '#1a1a1a'), 0, 0, 0); add(caja(0.3, 0.55, 0.02, '#7cc4ff', { e: '#4aa3ff', ei: 0.9 }), 0, 0, 0.03); break;
    case 'corazon': { const m = mat(A, { e: A, ei: 0.4 }); for (const [x, y, w, h] of [[-0.3, 0.2, 0.6, 0.6], [0.3, 0.2, 0.6, 0.6], [0, -0.1, 0.9, 0.6], [0, -0.45, 0.4, 0.3]]) { const c = new THREE.Mesh(boxGeo, m); c.scale.set(w, h, 0.4); c.position.set(x, y, 0); g.add(c); } break; }
    case 'piramide': { const n = 6; for (let i = 0; i < n; i++) { const s = (n - i) * 0.8; add(caja(s, 0.62, s, op.color || '#e2b86b'), 0, 0.31 + i * 0.62, 0); } break; }
    case 'bloque': add(caja(1, 0.6, 0.7, '#d9b26f'), 0, 0.3, 0); break;
    case 'cuadro': add(caja(1.6, 2.1, 0.12, '#c9a227', { m: 0.5, r: 0.4 }), 0, 0, 0); add(caja(1.3, 1.8, 0.04, '#3b4a2f'), 0, 0, 0.07); add(caja(0.5, 0.6, 0.02, '#d9a77c'), 0, 0.3, 0.1); add(caja(0.8, 0.8, 0.02, '#2b2118'), 0, -0.4, 0.09); add(caja(0.56, 0.3, 0.02, '#2b2118'), 0, 0.55, 0.1); break;
    case 'trono': add(caja(1.4, 0.4, 1.2, '#9b1c31'), 0, 0.6, 0); add(caja(1.4, 2.2, 0.3, '#9b1c31'), 0, 1.5, -0.5); add(caja(1.6, 0.2, 0.4, '#d4af37', { m: 0.6 }), 0, 2.65, -0.5); add(caja(0.2, 0.8, 1.2, '#d4af37', { m: 0.6 }), -0.75, 0.8, 0); add(caja(0.2, 0.8, 1.2, '#d4af37', { m: 0.6 }), 0.75, 0.8, 0); break;
    case 'libro': add(caja(0.7, 0.14, 0.9, A), 0, 0.07, 0); add(caja(0.66, 0.1, 0.86, '#fdf6e3'), 0.03, 0.07, 0); break;
    case 'pizarra': case 'pantalla': case 'cartel': {
      const tex = texturaTexto(op.texto || '', nombre === 'pantalla' ? { fondo: '#0d1b2a', color: '#7cf0ff', borde: '#1f6feb' } : nombre === 'cartel' ? { fondo: '#fdf6e3', color: '#1b1b1b', borde: '#c0392b' } : {});
      const w = op.ancho || 3.2, h = w * 0.625;
      add(caja(w + 0.2, h + 0.2, 0.12, nombre === 'pantalla' ? '#1a1a1a' : '#6b4422'), 0, (op.y0 ?? 1.4) + h / 2, 0);
      const plano = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })); add(plano, 0, (op.y0 ?? 1.4) + h / 2, 0.07);
      if (nombre !== 'pantalla') { add(caja(0.1, op.y0 ?? 1.4, 0.1, '#5a3a1e'), -w / 2 + 0.2, (op.y0 ?? 1.4) / 2, 0); add(caja(0.1, op.y0 ?? 1.4, 0.1, '#5a3a1e'), w / 2 - 0.2, (op.y0 ?? 1.4) / 2, 0); }
      break;
    }
    case 'computadora_antigua': for (let i = 0; i < 4; i++) { add(caja(0.9, 2.4, 0.7, '#4b5563'), -1.5 + i, 1.2, 0); const r = rng(i + 4); for (let k = 0; k < 10; k++) add(caja(0.08, 0.08, 0.02, r() > 0.5 ? '#ff5a5a' : '#ffd84a', { e: r() > 0.5 ? '#ff2a2a' : '#ffc400', ei: 1 }), -1.8 + i + (k % 4) * 0.2, 1.4 + Math.floor(k / 4) * 0.3, 0.36); } break;
    case 'robot': { add(caja(0.9, 1.0, 0.6, '#cfd8dc', { m: 0.6, r: 0.3 }), 0, 1.1, 0); add(caja(0.8, 0.7, 0.7, '#eceff1', { m: 0.5, r: 0.3 }), 0, 2.0, 0); for (const x of [-0.18, 0.18]) add(caja(0.16, 0.16, 0.04, '#4cf3ff', { e: '#4cf3ff', ei: 1.5 }), x, 2.05, 0.36); add(caja(0.06, 0.3, 0.06, '#90a4ae'), 0, 2.5, 0); add(esfera(0.1, '#ff5252', { e: '#ff5252' }), 0, 2.7, 0); for (const x of [-0.6, 0.6]) add(caja(0.2, 0.8, 0.2, '#b0bec5', { m: 0.5 }), x, 1.1, 0); for (const x of [-0.25, 0.25]) add(caja(0.25, 0.6, 0.25, '#90a4ae'), x, 0.3, 0); break; }
    case 'globo': { const s = esfera(1.2, '#1e6fd9', { r: 0.6 }, 32); add(s, 0, 1.4, 0); const r = rng(11); for (let i = 0; i < 40; i++) { const la = (r() - 0.5) * 2.4, lo = r() * 6.28; const c = caja(0.32, 0.32, 0.1, '#3fbf5f'); c.position.set(Math.cos(la) * Math.cos(lo) * 1.18, 1.4 + Math.sin(la) * 1.18, Math.cos(la) * Math.sin(lo) * 1.18); c.lookAt(0, 1.4, 0); g.add(c); } break; }
    case 'bandera': add(caja(0.08, 3, 0.08, '#cccccc', { m: 0.5 }), 0, 1.5, 0); { const cs = (op.colores || A).split('/'); cs.forEach((c, i) => add(caja(1.4, 0.8 / cs.length, 0.04, c), 0.74, 2.8 - (i + 0.5) * 0.8 / cs.length, 0)); } break;
    case 'muro': add(caja(op.ancho || 6, op.alto || 3, 0.5, op.color || '#9ea3a8'), 0, (op.alto || 3) / 2, 0); break;
    case 'escombros': { const r = rng(5); for (let i = 0; i < 14; i++) { const c = caja(0.3 + r() * 0.6, 0.2 + r() * 0.5, 0.3 + r() * 0.6, ['#8d8d8d', '#a89f91', '#6e6e6e'][i % 3]); c.position.set((r() - 0.5) * 3, 0.15, (r() - 0.5) * 2); c.rotation.set(r(), r(), r()); g.add(c); } break; }
    case 'olivo': add(caja(0.3, 1.2, 0.3, '#7a5a3a'), 0, 0.6, 0); add(caja(1.5, 0.9, 1.4, '#8aa66b'), 0, 1.6, 0); add(caja(1.0, 0.6, 1.0, '#9cb87a'), 0.3, 2.2, 0); break;
    case 'paloma': add(caja(0.5, 0.3, 0.3, '#ffffff'), 0, 0, 0); add(caja(0.2, 0.2, 0.2, '#ffffff'), 0.3, 0.12, 0); add(caja(0.08, 0.05, 0.05, '#f5a623'), 0.43, 0.1, 0); { const a1 = add(caja(0.3, 0.05, 0.5, '#f2f2f2'), 0, 0.12, 0.3); a1.name = 'ala1'; const a2 = add(caja(0.3, 0.05, 0.5, '#f2f2f2'), 0, 0.12, -0.3); a2.name = 'ala2'; } break;
    case 'puente': { const L = op.largo || 14; add(caja(L, 0.3, 1.4, '#d9d9d9'), 0, 2.2, 0); for (let x = -L / 2 + 1; x <= L / 2 - 1; x += 2) add(caja(0.4, 2.2, 0.8, '#bdbdbd'), x, 1.1, 0); for (const x of [-L / 4, L / 4]) { add(caja(0.5, 4.5, 0.6, '#e0e0e0'), x, 4.4, 0); for (let k = -3; k <= 3; k++) { if (!k) continue; const c = caja(0.04, 0.04, 1, '#ffffff'); const dx = k * 0.6, dy = 4.4; c.scale.set(0.04, 0.04, Math.hypot(dx, dy - 2.4)); c.position.set(x + dx / 2, 2.35 + (dy - 2.4) / 2 + 1.5, 0); c.lookAt(x + dx, 2.35, 0); g.add(c); } } break; }
    case 'torre_petrolera': { const m = mat('#2d2d2d'); for (const s of [-1, 1]) for (const z of [-1, 1]) { const c = new THREE.Mesh(boxGeo, m); c.scale.set(0.12, 5, 0.12); c.position.set(s * 0.6, 2.5, z * 0.6); c.rotation.z = -s * 0.1; c.rotation.x = z * 0.1; g.add(c); } for (let y = 0.8; y < 5; y += 1) add(caja(1.3 - y * 0.18, 0.08, 1.3 - y * 0.18, '#2d2d2d'), 0, y, 0); add(caja(1.6, 0.3, 1.6, '#3a3a3a'), 0, 0.15, 0); break; }
    case 'bomba_petroleo': { add(caja(0.3, 1.6, 0.3, '#333'), 0, 0.8, 0); const b = add(caja(2.4, 0.25, 0.3, '#e67e22'), 0, 1.7, 0); b.name = 'balancin'; add(caja(0.6, 0.6, 0.4, '#e67e22'), 1.2, 1.7, 0); break; }
    case 'lancha': add(caja(1.8, 0.4, 0.8, '#ffffff'), 0, 0.2, 0); add(caja(0.6, 0.35, 0.6, '#2e86de'), -0.2, 0.55, 0); break;
    case 'templo': add(caja(3.6, 0.3, 2.2, '#e8dcc3'), 0, 0.15, 0); for (let x = -1.5; x <= 1.5; x += 0.75) add(cilindro(0.15, 0.15, 2, '#f2eadb'), x, 1.3, 0.8); add(caja(3.6, 0.3, 2.2, '#e8dcc3'), 0, 2.45, 0); { const t = cono(2.2, 0.8, '#e8dcc3', {}, 4); t.rotation.y = Math.PI / 4; t.scale.z = 0.6; add(t, 0, 3.0, 0); } break;
    case 'taj_mahal': add(caja(4, 1.8, 3, '#f7f3ea'), 0, 0.9, 0); add(esfera(1.2, '#fbf8f1', {}, 24), 0, 2.6, 0); add(cono(0.18, 0.7, '#d4af37', { m: 0.5 }), 0, 4.0, 0); for (const x of [-1.6, 1.6]) { add(esfera(0.45, '#fbf8f1'), x, 2.1, 0.9); } for (const x of [-2.6, 2.6]) { add(cilindro(0.18, 0.22, 3.6, '#f7f3ea'), x, 1.8, 1.6); add(esfera(0.28, '#fbf8f1'), x, 3.8, 1.6); } add(caja(1.0, 1.3, 0.05, '#c9b38a'), 0, 0.75, 1.51); break;
    case 'cama': add(caja(1.4, 0.4, 2.4, '#8b5a2b'), 0, 0.3, 0); add(caja(1.3, 0.2, 2.2, '#ecf0f1'), 0, 0.6, 0); add(caja(1.2, 0.15, 1.2, op.color || '#5dade2'), 0, 0.72, 0.4); add(caja(0.9, 0.2, 0.4, '#ffffff'), 0, 0.75, -0.85); break;
    case 'reloj': { add(cilindro(0.9, 0.9, 0.15, '#ffffff'), 0, 0, 0).rotation.x = Math.PI / 2; const m = add(caja(0.08, 0.7, 0.05, '#111'), 0, 0.3, 0.1); m.name = 'aguja'; m.geometry = boxGeo; const h = add(caja(0.1, 0.45, 0.05, '#c0392b'), 0, 0.2, 0.12); h.name = 'aguja2'; break; }
    case 'cerebro': { const r = rng(9); add(esfera(1, '#f4a6b8', {}, 20), 0, 0, 0).scale.set(1.2, 0.9, 1); for (let i = 0; i < 26; i++) { const c = esfera(0.28, '#ee8fa6', {}, 10); const a = r() * 6.28, b = (r() - 0.3) * 1.6; c.position.set(Math.cos(a) * Math.cos(b) * 1.05, Math.sin(b) * 0.8, Math.sin(a) * Math.cos(b) * 0.9); g.add(c); } break; }
    case 'chip': add(caja(1.6, 0.2, 1.6, '#1f2937'), 0, 0.1, 0); add(caja(0.9, 0.06, 0.9, '#d4af37', { m: 0.7, r: 0.3 }), 0, 0.23, 0); for (let i = -3; i <= 3; i++) for (const s of [-1, 1]) { add(caja(0.08, 0.06, 0.3, '#c0c0c0', { m: 0.8 }), i * 0.2, 0.08, s * 0.92); add(caja(0.3, 0.06, 0.08, '#c0c0c0', { m: 0.8 }), s * 0.92, 0.08, i * 0.2); } break;
    case 'nube': for (const [x, y, s] of [[0, 0, 0.9], [0.8, -0.1, 0.7], [-0.8, -0.1, 0.7], [0.3, 0.4, 0.6]]) add(esfera(s, '#ffffff', { r: 1 }, 12), x, y, 0); break;
    case 'sol': add(esfera(1, '#ffd84a', { e: '#ffb300', ei: 1.2 }), 0, 0, 0); break;
    case 'luna': add(esfera(1, '#f0f0e8', { e: '#c8c8b8', ei: 0.5 }), 0, 0, 0); break;
    case 'montana': { const c = cono(op.r || 4, op.alto || 5, op.color || '#6b7b5b', {}, 6); add(c, 0, (op.alto || 5) / 2, 0); add(cono((op.r || 4) * 0.3, (op.alto || 5) * 0.3, '#ffffff', {}, 6), 0, (op.alto || 5) * 0.85, 0); break; }
    case 'volcan': { add(cilindro(1.2, 4.5, 4, '#4a3b35', {}, 10), 0, 2, 0); add(cilindro(1.0, 1.0, 0.1, '#ff5a1f', { e: '#ff3d00', ei: 2 }, 10), 0, 4.02, 0); break; }
    case 'caja_regalo': add(caja(0.8, 0.7, 0.8, A), 0, 0.35, 0); add(caja(0.84, 0.72, 0.14, '#ffd84a'), 0, 0.36, 0); add(caja(0.14, 0.72, 0.84, '#ffd84a'), 0, 0.36, 0); break;
    case 'tren': add(caja(3, 1.4, 1.2, A), 0, 1.0, 0); add(caja(1, 0.8, 1.2, '#2c3e50'), 1.2, 2.0, 0); add(cilindro(0.2, 0.25, 0.7, '#2c3e50'), -1.0, 2.0, 0); for (const x of [-1, 0, 1]) for (const z of [-0.6, 0.6]) { const r = cilindro(0.35, 0.35, 0.15, '#111'); r.rotation.x = Math.PI / 2; add(r, x, 0.35, z); } break;
    case 'microfono': add(cilindro(0.04, 0.04, 1.5, '#333'), 0, 0.75, 0); add(esfera(0.16, '#555', { m: 0.6 }), 0, 1.6, 0); break;
    case 'avion': add(caja(4, 0.6, 0.6, '#ecf0f1'), 0, 0, 0); add(caja(0.8, 0.1, 4, '#bdc3c7'), 0.2, 0, 0); add(caja(0.5, 0.8, 0.1, A), -1.8, 0.45, 0); add(cono(0.3, 0.6, '#ecf0f1'), 2.2, 0, 0).rotation.z = -Math.PI / 2; break;
    case 'estrella': { const s = new THREE.Shape(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.4 : 1, a = i * Math.PI / 5 - Math.PI / 2; i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(Math.cos(a) * r, Math.sin(a) * r); } const m = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.25, bevelEnabled: false }), mat('#ffd84a', { e: '#ffb300', ei: 0.6 })); add(m, 0, 0, 0); break; }
    default: add(caja(1, 1, 1, A), 0, 0.5, 0);
  }
  return g;
}

// ------------------------------------------------------------ escenarios
const SETS = {};
function suelo(c, tam = 60, opts) { const m = new THREE.Mesh(new THREE.PlaneGeometry(tam, tam), mat(c, opts)); m.rotation.x = -Math.PI / 2; m.receiveShadow = true; return m; }
function cieloGrad(top, bot) {
  const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, top); gr.addColorStop(1, bot); g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function bokeh(grupo, n, colorA, colorB, seed, radio = 20) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(0.08 + r() * 0.22, 12), new THREE.MeshBasicMaterial({ color: r() > 0.5 ? colorA : colorB, transparent: true, opacity: 0.25 + r() * 0.5, depthWrite: false }));
    m.position.set((r() - 0.5) * radio * 1.6, 1 + r() * 12, -8 - r() * radio); m.userData.fase = r() * 6; grupo.add(m); grupo.userData.bokeh = (grupo.userData.bokeh || []).concat([m]);
  }
}

function construirSet(nombre, sc) {
  const g = new THREE.Group();
  const r = rng(nombre.length * 31 + 7);
  let fondo = '#0b1230', niebla = null, luzAmb = 0.9, luzSol = 1.6, solCol = '#fff2dd', hemiA = '#bcd3ff', hemiB = '#2a2a40', solPos = [5, 9, 6];
  const add = (m) => { g.add(m); return m; };
  switch (nombre) {
    case 'estudio': default: {
      fondo = '#141b4d'; add(suelo('#1b2266'));
      const grid = new THREE.GridHelper(60, 60, 0x3d4fd6, 0x2b3aa8); grid.position.y = 0.01; grid.material.transparent = true; grid.material.opacity = 0.6; add(grid);
      bokeh(g, 90, '#ffd36b', '#8fa8ff', 3); niebla = ['#141b4d', 12, 34]; hemiA = '#9fb4ff'; luzSol = 1.4; break;
    }
    case 'parque': {
      fondo = cieloGrad('#6ec6ff', '#dff3ff'); add(suelo('#6cc551'));
      const camino = suelo('#e3c58f', 1); camino.scale.set(3, 40, 1); camino.position.y = 0.02; add(camino);
      for (let i = 0; i < 14; i++) { const t = crearProp('arbol', {}); t.position.set((r() > 0.5 ? 1 : -1) * (3 + r() * 6), 0, -2 - r() * 14); t.scale.setScalar(0.8 + r() * 0.5); add(t); }
      for (let i = 0; i < 4; i++) { const n = crearProp('nube', {}); n.position.set(-8 + i * 5, 9 + r() * 2, -18); add(n); g.userData.nubes = (g.userData.nubes || []).concat([n]); }
      niebla = ['#dff3ff', 18, 45]; luzSol = 2.2; hemiA = '#ffffff'; hemiB = '#5a8f3a'; break;
    }
    case 'ciudad': case 'ciudad_noche': {
      const noche = nombre === 'ciudad_noche';
      fondo = noche ? cieloGrad('#060a24', '#25306a') : cieloGrad('#7cc0ff', '#e3f2ff'); add(suelo(noche ? '#23263a' : '#8d93a3'));
      const calle = suelo('#2f3240', 1); calle.scale.set(5, 60, 1); calle.position.y = 0.02; add(calle);
      for (let z = -2; z > -40; z -= 3) for (const s of [-1, 1]) { const e = crearProp('edificio', { alto: 3 + r() * 9, color: noche ? ['#283353', '#33284f', '#1f3a4a'][Math.floor(r() * 3)] : ['#5d6d8e', '#8e7d6d', '#6d8e86', '#a3aab8'][Math.floor(r() * 4)], semilla: Math.floor(r() * 100) }); e.position.set(s * (4.2 + r() * 2), 0, z); add(e); }
      if (noche) { bokeh(g, 40, '#ffd36b', '#ff7ad9', 9); luzSol = 0.6; hemiA = '#5266c8'; } else luzSol = 2; niebla = [noche ? '#1b2250' : '#d9ecff', 15, 45]; break;
    }
    case 'oceano': case 'oceano_noche': case 'oceano_tarde': case 'cubierta_noche': {
      const cub = nombre === 'cubierta_noche';
      const noche = nombre === 'oceano_noche' || cub, tarde = nombre === 'oceano_tarde';
      const elev = noche ? 4 : tarde ? 5 : 22, azi = tarde ? 140 : 35;
      const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elev), THREE.MathUtils.degToRad(azi));
      if (noche) {
        fondo = cieloGrad('#01030c', '#16244f');
        const l = crearProp('luna', {}); l.position.set(-14, 14, -60); l.scale.setScalar(3.2); add(l);
        const r2 = rng(3); const sg = new THREE.BufferGeometry(); const pts = [];
        for (let i = 0; i < 1400; i++) { const a = r2() * Math.PI * 2, b2 = 0.04 + r2() * 1.2; pts.push(Math.cos(a) * Math.cos(b2) * 150, Math.sin(b2) * 150, Math.sin(a) * Math.cos(b2) * 150); }
        sg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); add(new THREE.Points(sg, new THREE.PointsMaterial({ color: '#ffffff', size: 0.9, sizeAttenuation: true, fog: false })));
        luzSol = 0.7; hemiA = '#4a64b8'; hemiB = '#050814'; solCol = '#bcd0ff'; luzAmb = 0.55; solPos = [-8, 10, -6];
      } else {
        const sky = new Sky(); sky.scale.setScalar(1400); const u = sky.material.uniforms;
        u.turbidity.value = tarde ? 6 : 4; u.rayleigh.value = tarde ? 2.6 : 1.2; u.mieCoefficient.value = 0.005; u.mieDirectionalG.value = 0.86; u.sunPosition.value.copy(sunDir); add(sky);
        fondo = null; g.userData.expo = 0.5; luzAmb = 1.8; luzSol = tarde ? 4 : 4.6; solCol = tarde ? '#ffb070' : '#fff1dc'; hemiA = tarde ? '#ffc6a0' : '#cfe6ff'; hemiB = '#204060'; solPos = [sunDir.x * 20, Math.max(4, sunDir.y * 20), sunDir.z * 20];
      }
      const agua = new Water(new THREE.PlaneGeometry(3000, 3000), { textureWidth: 512, textureHeight: 512, waterNormals: AGUA_TEX, sunDirection: noche ? new THREE.Vector3(-0.3, 0.3, -1).normalize() : sunDir, sunColor: noche ? 0x8899cc : 0xffffff, waterColor: noche ? 0x020c1c : tarde ? 0x0a2a3a : 0x02304a, distortionScale: 3.2, fog: false });
      agua.rotation.x = -Math.PI / 2; agua.position.y = 0.02; add(agua); g.userData.water = agua;
      if (cub) {
        agua.position.y = -7;
        const tabla = new THREE.Mesh(new THREE.PlaneGeometry(40, 16), new THREE.MeshStandardMaterial({ color: '#8a6a45', roughness: 0.8 })); tabla.rotation.x = -Math.PI / 2; tabla.position.set(0, 0, 4); tabla.receiveShadow = true; add(tabla);
        for (let x = -20; x <= 20; x += 0.5) { const l = caja(0.02, 0.005, 16, '#5d4630'); l.position.set(x, 0.005, 4); add(l); }
        const blanco = '#efeae0';
        for (let x = -20; x <= 20; x += 1.2) { const p = caja(0.08, 1.1, 0.08, blanco); p.position.set(x, 0.55, -3.9); add(p); }
        for (const y of [1.1, 0.7, 0.35]) { const r1 = caja(40, 0.06, 0.08, blanco); r1.position.set(0, y, -3.9); add(r1); }
        for (const x of [-7, 0, 7]) { const f = caja(0.1, 3, 0.1, '#222'); f.position.set(x, 1.5, -3.2); add(f); const b = caja(0.32, 0.32, 0.32, '#ffe6a8', { e: '#ffcf70', ei: 2 }); b.position.set(x, 3.05, -3.2); add(b); const pl = new THREE.PointLight('#ffcf80', 10, 9, 1.4); pl.position.set(x, 2.9, -3); add(pl); }
        const pared = caja(40, 3.5, 0.3, blanco); pared.position.set(0, 1.75, 12); add(pared);
        luzAmb = 0.75; luzSol = 0.9;
      }
      niebla = null; break;
    }
    case 'fondo_mar': {
      fondo = '#03182b'; niebla = ['#03182b', 6, 34];
      const arena = suelo('#3d4a4f', 120); add(arena);
      const r2 = rng(11); for (let i = 0; i < 40; i++) { const roca = esfera(0.3 + r2() * 0.8, '#2d3a40', {}, 7); roca.scale.y = 0.4; roca.position.set((r2() - 0.5) * 40, 0, -r2() * 30 + 6); add(roca); }
      luzAmb = 0.7; luzSol = 0.6; solCol = '#6fb6ff'; hemiA = '#2f6f9f'; hemiB = '#020a12'; solPos = [2, 14, 3];
      const foco = new THREE.SpotLight('#cfe8ff', 120, 40, 0.5, 0.6, 1.2); foco.position.set(6, 9, 10); foco.target.position.set(0, 0, -3); add(foco); add(foco.target);
      break;
    }
    case 'desierto': case 'arena': {
      fondo = cieloGrad('#ffb46b', '#ffe8c2'); add(suelo('#e6c07a'));
      for (let i = 0; i < (nombre === 'desierto' ? 3 : 0); i++) { const p = crearProp('piramide', {}); p.position.set(-6 + i * 7, 0, -18 - i * 6); p.scale.setScalar(2.2 - i * 0.4); add(p); }
      for (let i = 0; i < 8; i++) { const d = new THREE.Mesh(new THREE.SphereGeometry(4, 10, 6), mat('#dcb46c')); d.scale.y = 0.25; d.position.set((r() - 0.5) * 40, 0, -10 - r() * 25); add(d); }
      const s = crearProp('sol', {}); s.position.set(-7, 10, -40); s.scale.setScalar(2.5); add(s); niebla = ['#ffe0b0', 20, 60]; luzSol = 2.4; solCol = '#ffe0b0'; hemiB = '#a67b3d'; break;
    }
    case 'espacio': {
      fondo = '#02010a'; const r2 = rng(5);
      for (let i = 0; i < 500; i++) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.05 + r2() * 0.07, 4, 3), new THREE.MeshBasicMaterial({ color: r2() > 0.8 ? '#ffd7a8' : '#ffffff' })); const a = r2() * 6.28, b = (r2() - 0.5) * 3; s.position.set(Math.cos(a) * 40 * Math.cos(b), Math.sin(b) * 40, Math.sin(a) * 40 * Math.cos(b)); add(s); }
      const pl = esfera(6, '#b36bff', { r: 0.8 }, 32); pl.position.set(8, 2, -25); add(pl);
      const anillo = new THREE.Mesh(new THREE.RingGeometry(8, 11, 48), new THREE.MeshBasicMaterial({ color: '#e6c8ff', side: THREE.DoubleSide, transparent: true, opacity: 0.6 })); anillo.position.copy(pl.position); anillo.rotation.x = 1.2; add(anillo);
      const luna = crearProp('luna', {}); luna.position.set(0, -6, -2); luna.scale.setScalar(6); add(luna); g.userData.sinSuelo = true; luzSol = 2.4; hemiA = '#6b5bd6'; hemiB = '#000000'; break;
    }
    case 'luna': {
      fondo = '#000000'; add(suelo('#9a9a9a', 60, { r: 1 }));
      for (let i = 0; i < 25; i++) { const c = new THREE.Mesh(new THREE.TorusGeometry(0.6 + r() * 1.5, 0.15, 6, 18), mat('#8a8a8a')); c.rotation.x = -Math.PI / 2; c.position.set((r() - 0.5) * 30, 0.02, -2 - r() * 25); add(c); }
      const t = esfera(2.2, '#2f7de1', { e: '#103a80', ei: 0.4 }, 24); t.position.set(-6, 14, -35); add(t);
      const r2 = rng(5); for (let i = 0; i < 300; i++) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.06, 4, 3), new THREE.MeshBasicMaterial({ color: '#fff' })); s.position.set((r2() - 0.5) * 90, 4 + r2() * 40, -40); add(s); }
      luzSol = 2.8; hemiA = '#777'; hemiB = '#111'; break;
    }
    case 'habitacion': case 'aula': case 'oficina': case 'laboratorio': {
      const ccol = { habitacion: '#f3d9b1', aula: '#cfe8d0', oficina: '#d9dee6', laboratorio: '#e8f4f8' }[nombre];
      fondo = ccol; add(suelo(nombre === 'habitacion' ? '#b07a4f' : '#9aa5b1'));
      const pared = caja(20, 8, 0.3, ccol); en(pared, 0, 4, -4); add(pared);
      for (const s of [-1, 1]) { const p = caja(0.3, 8, 14, ccol); en(p, s * 7, 4, 2); add(p); }
      const vent = caja(2.6, 1.8, 0.1, '#9fd8ff', { e: '#bfe6ff', ei: 0.5 }); en(vent, -3.5, 3.6, -3.8); add(vent);
      const marco = caja(2.8, 0.12, 0.15, '#ffffff'); en(marco, -3.5, 3.6, -3.75); add(marco);
      if (nombre === 'aula') { const p = crearProp('pizarra', { texto: sc.pizarra || 'Hoy: historia', ancho: 4.2, y0: 1.2 }); p.position.set(1.5, 0, -3.7); add(p); }
      if (nombre === 'laboratorio') { for (let i = 0; i < 3; i++) { const m = crearProp('mesa', {}); m.position.set(-4 + i * 4, 0, -2.5); add(m); } }
      if (nombre === 'oficina') { for (let i = 0; i < 2; i++) { const m = crearProp('mesa', {}); m.position.set(-3.5 + i * 7, 0, -2.6); add(m); const l = crearProp('laptop', {}); l.position.set(-3.5 + i * 7, 0.98, -2.6); add(l); } }
      if (nombre === 'habitacion') { const c = crearProp('cama', {}); c.position.set(4, 0, -2); c.rotation.y = -Math.PI / 2; add(c); }
      const lamp = new THREE.PointLight('#ffe3b0', 25, 20); lamp.position.set(0, 6, 1); add(lamp);
      luzSol = 1.2; hemiA = '#fff4e0'; hemiB = '#6b5540'; niebla = null; break;
    }
    case 'bunker': {
      fondo = '#090b10'; add(suelo('#1b1e24'));
      const pared = caja(20, 8, 0.3, '#22262e'); en(pared, 0, 4, -4); add(pared);
      for (let i = -2; i <= 2; i++) { const p = crearProp('pantalla', { texto: sc.pantalla || 'ALERTA', ancho: 2.4, y0: 2.2 }); p.position.set(i * 2.7, 0, -3.7); add(p); }
      const roja = new THREE.PointLight('#ff2a2a', 40, 25); roja.position.set(0, 6, 0); add(roja); g.userData.alarma = roja;
      luzSol = 0.4; hemiA = '#552222'; hemiB = '#000'; break;
    }
    case 'castillo': case 'palacio': {
      fondo = '#2a1a14'; add(suelo('#5a3d2b'));
      const alf = suelo('#9b1c31', 1); alf.scale.set(2.4, 20, 1); alf.position.y = 0.02; add(alf);
      const pared = caja(24, 10, 0.4, '#7d6a5a'); en(pared, 0, 5, -5); add(pared);
      for (let x = -9; x <= 9; x += 4.5) { const c = cilindro(0.45, 0.45, 9, '#a08d7a'); en(c, x, 4.5, -4); add(c); }
      for (const x of [-4.5, 4.5]) { const b = crearProp('bandera', { colores: '#9b1c31/#d4af37' }); b.position.set(x, 3, -4.5); add(b); }
      const fuego = new THREE.PointLight('#ff9a3c', 30, 20); fuego.position.set(0, 5, 2); add(fuego);
      luzSol = 0.9; hemiA = '#ffcf9a'; hemiB = '#3a2010'; break;
    }
    case 'museo': {
      fondo = '#e9e4da'; add(suelo('#b49a7a'));
      const pared = caja(24, 9, 0.3, '#d8cfc0'); en(pared, 0, 4.5, -4); add(pared);
      for (const x of [-5, 5]) { const c = crearProp('cuadro', {}); c.position.set(x, 3.2, -3.8); c.scale.setScalar(0.9); add(c); }
      luzSol = 1.4; hemiA = '#fff8ec'; hemiB = '#7a6040'; break;
    }
    case 'calle_antigua': {
      fondo = cieloGrad('#87c5ff', '#fdf0d5'); add(suelo('#c2a27a'));
      const colores = ['#f4d35e', '#ee964b', '#5fa8d3', '#f95738', '#83c5be', '#e9c46a'];
      for (let i = 0; i < 12; i++) { const c = crearProp('casa_colonial', { color: colores[i % 6] }); c.position.set((i % 2 ? 1 : -1) * 5, 0, -3 - Math.floor(i / 2) * 3.4); c.rotation.y = (i % 2 ? -1 : 1) * Math.PI / 2; add(c); }
      for (let i = 0; i < 3; i++) { const p = crearProp('palmera', {}); p.position.set(-3 + i * 3, 0, -14); add(p); }
      niebla = ['#fdf0d5', 18, 45]; luzSol = 2.3; break;
    }
    case 'lago': {
      fondo = cieloGrad('#ff9e5e', '#ffe2b8');
      const agua = new THREE.Mesh(new THREE.PlaneGeometry(90, 90, 50, 50), new THREE.MeshStandardMaterial({ color: '#2f7f8f', roughness: 0.3, flatShading: true })); agua.rotation.x = -Math.PI / 2; add(agua); g.userData.agua = agua;
      const orilla = caja(30, 0.4, 6, '#c9b27a'); en(orilla, 0, 0.1, 4); add(orilla);
      for (let i = 0; i < 6; i++) { const t = crearProp(i % 2 ? 'torre_petrolera' : 'bomba_petroleo', {}); t.position.set(-14 + i * 6 + r() * 2, 0, -14 - r() * 10); add(t); }
      const s = crearProp('sol', {}); s.position.set(5, 5, -45); s.scale.setScalar(3); add(s);
      niebla = ['#ffd2a0', 20, 70]; luzSol = 2; solCol = '#ffc48a'; break;
    }
    case 'nieve': {
      fondo = cieloGrad('#9fb8d6', '#eef4fb'); add(suelo('#f4f8fc'));
      for (let i = 0; i < 10; i++) { const m = crearProp('montana', { r: 5, alto: 7, color: '#8a9bb0' }); m.position.set(-25 + i * 6, 0, -30 - r() * 8); add(m); }
      for (let i = 0; i < 10; i++) { const t = crearProp('arbol', { color: '#2f6b4f' }); t.position.set((r() - 0.5) * 24, 0, -4 - r() * 16); add(t); }
      niebla = ['#eef4fb', 15, 50]; luzSol = 1.8; break;
    }
    case 'selva': {
      fondo = cieloGrad('#7fd3a0', '#e6fff0'); add(suelo('#3f8f3a'));
      for (let i = 0; i < 24; i++) { const t = crearProp(r() > 0.5 ? 'palmera' : 'arbol', { color: ['#2e8b57', '#3aa655', '#1f7a3f'][i % 3] }); t.position.set((r() > 0.5 ? 1 : -1) * (2.8 + r() * 8), 0, -1 - r() * 18); t.scale.setScalar(1 + r() * 0.7); add(t); }
      niebla = ['#bfe8c8', 10, 40]; luzSol = 1.9; break;
    }
    case 'montanas': {
      fondo = cieloGrad('#5aa9ff', '#dff0ff'); add(suelo('#7cab5a'));
      for (let i = 0; i < 8; i++) { const m = crearProp('montana', { r: 6, alto: 9 + r() * 5, color: '#5b7a4a' }); m.position.set(-24 + i * 7, 0, -26 - r() * 8); add(m); }
      niebla = ['#dff0ff', 18, 55]; luzSol = 2.2; break;
    }
    case 'volcan': {
      fondo = cieloGrad('#2a0d08', '#8a3a1a'); add(suelo('#3b2a24'));
      const v = crearProp('volcan', {}); v.position.set(0, 0, -20); v.scale.setScalar(2.6); add(v);
      const lava = new THREE.PointLight('#ff5a1f', 120, 60); lava.position.set(0, 14, -18); add(lava);
      for (let i = 0; i < 8; i++) { const c = crearProp('casa', { color: '#d8c3a5' }); c.position.set(-8 + i * 2.6, 0, -5 - (i % 2) * 3); add(c); }
      niebla = ['#5a2412', 12, 50]; luzSol = 0.8; hemiA = '#ff9a6b'; break;
    }
    case 'cerebro': {
      fondo = '#1a0f2e'; const c = crearProp('cerebro', {}); c.position.set(0, 3.5, -8); c.scale.setScalar(3.2); add(c); g.userData.cerebro = c;
      add(suelo('#26164a')); bokeh(g, 80, '#ff7ad9', '#7afcff', 4); luzSol = 1.5; hemiA = '#c9a8ff'; break;
    }
    case 'ruinas': {
      fondo = cieloGrad('#8c8476', '#d6cbb8'); add(suelo('#a89f91'));
      for (let i = 0; i < 6; i++) { const e = crearProp('escombros', {}); e.position.set((r() - 0.5) * 16, 0, -3 - r() * 12); add(e); }
      for (let i = 0; i < 5; i++) { const m = caja(1.5 + r() * 2, 1 + r() * 4, 1.5, '#9a9184'); en(m, (r() > 0.5 ? 1 : -1) * (4 + r() * 5), 1.5, -6 - r() * 12); add(m); }
      niebla = ['#bdb3a2', 10, 40]; luzSol = 1.2; break;
    }
  }
  return { g, fondo, niebla, luzAmb, luzSol, solCol, hemiA, hemiB, solPos, expo: g.userData.expo };
}

// ------------------------------------------------------------ partículas / efectos
function crearFX(tipo, seed) {
  const g = new THREE.Group(); const r = rng(seed);
  const n = { corazones: 26, confeti: 120, lluvia: 300, nieve: 220, chispas: 80, humo: 30, polvo: 60, burbujas: 40, estrellas: 50, ceniza: 160, zzz: 6, interrogacion: 8, ideas: 10, notas: 14, dinero: 30 }[tipo] || 0;
  for (let i = 0; i < n; i++) {
    let m;
    if (tipo === 'corazones') { m = crearProp('corazon', { color: r() > 0.5 ? '#ff4d7d' : '#ff8fb1' }); m.scale.setScalar(0.25 + r() * 0.25); }
    else if (tipo === 'confeti') m = caja(0.12, 0.06, 0.02, ['#ff4d4d', '#ffd84a', '#4dd2ff', '#7dff6b', '#ff7ad9'][i % 5], { r: 0.5 });
    else if (tipo === 'lluvia') m = caja(0.02, 0.5, 0.02, '#a8c8ff', { t: true, o: 0.6 });
    else if (tipo === 'nieve' || tipo === 'ceniza') m = caja(0.08, 0.08, 0.08, tipo === 'nieve' ? '#ffffff' : '#555049');
    else if (tipo === 'chispas') m = caja(0.06, 0.06, 0.06, '#ffd36b', { e: '#ff9f1a', ei: 2 });
    else if (tipo === 'humo' || tipo === 'polvo') { m = esfera(0.5 + r() * 0.6, tipo === 'humo' ? '#7d7d7d' : '#d8c3a0', { t: true, o: 0.35 }, 8); }
    else if (tipo === 'burbujas') m = esfera(0.1 + r() * 0.12, '#bfefff', { t: true, o: 0.5 }, 8);
    else if (tipo === 'estrellas' || tipo === 'ideas') { m = crearProp('estrella', {}); m.scale.setScalar(0.12 + r() * 0.12); }
    else if (tipo === 'dinero') m = caja(0.5, 0.02, 0.25, '#3cb371');
    else if (tipo === 'notas') { m = new THREE.Group(); const a = caja(0.18, 0.14, 0.04, '#111'); m.add(a); const b = caja(0.04, 0.5, 0.04, '#111'); b.position.set(0.08, 0.25, 0); m.add(b); }
    else m = caja(0.2, 0.2, 0.2, '#ffffff');
    m.userData = { x: (r() - 0.5) * 9, y: r() * 9, z: -1 - r() * 6, v: 0.5 + r(), f: r() * 6.28, rx: r() * 4, ry: r() * 4 };
    g.add(m);
  }
  g.userData.tipo = tipo; return g;
}
function animarFX(g, t) {
  const tipo = g.userData.tipo;
  g.children.forEach(m => {
    const u = m.userData;
    if (tipo === 'lluvia') { m.position.set(u.x, 10 - ((u.y + t * 14 * u.v) % 11), u.z); }
    else if (tipo === 'nieve' || tipo === 'ceniza' || tipo === 'confeti' || tipo === 'dinero') { m.position.set(u.x + Math.sin(t * u.v + u.f) * 0.5, 10 - ((u.y + t * 1.4 * u.v) % 11), u.z); m.rotation.set(t * u.rx, t * u.ry, 0); }
    else if (tipo === 'corazones' || tipo === 'burbujas' || tipo === 'chispas' || tipo === 'estrellas' || tipo === 'ideas' || tipo === 'notas') { m.position.set(u.x * 0.6 + Math.sin(t * 1.5 + u.f) * 0.4, ((u.y + t * 1.2 * u.v) % 8), u.z + 2); m.rotation.y = t * 1.5 + u.f; }
    else if (tipo === 'humo' || tipo === 'polvo') { const k = (u.y / 9 + t * 0.08 * u.v) % 1; const hm = tipo === 'humo'; m.position.set(u.x * 1.4 + k * 2, k * 8, u.z - (hm ? 9 : 4)); m.scale.setScalar(hm ? 0.5 + k * 2.2 : 0.3 + k * 0.9); m.material.opacity = (hm ? 0.3 : 0.25) * (1 - k); }
  });
}

// ------------------------------------------------------------ timeline de actores
function estadoActor(acc, t, dur, base) {
  // acc: lista [{accion, ini, args}] ya resuelta en segundos
  let x = base.x, z = base.z, rotY = 0, actual = { accion: 'habla', ini: 0 }, mov = false, expr = null, mirX = 0;
  for (const a of acc) {
    if (a.ini > t) break;
    actual = a;
    if (a.accion === 'camina' || a.accion === 'corre') {
      const d = Math.hypot(a.x1 - a.x0, a.z1 - a.z0), v = a.accion === 'corre' ? 3.2 : 1.6;
      const dd = a.dur || Math.max(0.6, d / v);
      const k = clamp((t - a.ini) / dd);
      x = lerp(a.x0, a.x1, k); z = lerp(a.z0, a.z1, k); mov = k < 1;
      const ang = Math.atan2(a.x1 - a.x0, a.z1 - a.z0);
      rotY = mov ? ang : lerp(ang, 0, easeIO((t - a.ini - dd) / 0.5));
    } else if (a.accion === 'gira') { rotY = a.ang; }
    else if (a.accion === 'mira') { rotY = a.ang; }
    else if (a.accion === 'teleporta') { x = a.x1; z = a.z1; }
    if (a.expr) expr = a.expr;
    if (a.accion !== 'camina' && a.accion !== 'corre' && a.accion !== 'gira' && a.accion !== 'mira' && !(a.accion === 'habla' && rotY)) { if (a.accion !== 'mira') rotY = rotY * (1 - easeIO((t - a.ini) / 0.4)); }
  }
  return { x, z, rotY, accion: actual.accion, tau: t - actual.ini, mov, expr: actual.expr || null, k: 0, mirX };
}

// ------------------------------------------------------------ cámara
// Cortes automáticos: cada escena se divide en planos de ~2.5–3.5 s con cámaras distintas.
function camaraEn(sc, t, dur, actores) {
  const r = rng(Math.round((sc.ini || 0) * 1000) + 7);
  const cortes = [0]; let acc = 0;
  const largo = DATA.plano || 2.4; while (true) { acc += largo + r() * largo * 0.5; if (acc > dur - largo * 0.7) break; cortes.push(acc); }
  let k = 0; while (k + 1 < cortes.length && t >= cortes[k + 1]) k++;
  const t0 = cortes[k], t1 = k + 1 < cortes.length ? cortes[k + 1] : dur;
  const base = sc.cam || 'medio';
  let cam = base;
  if (k > 0 && !sc.fijo) {
    const ids = base.startsWith('barco') ? [] : Object.keys(actores || {});
    const pick = (i) => ids[(i + Math.floor(r() * 7)) % ids.length];
    const conBarco = mundo && mundo.props.some(o => o.userData.titanic);
    const pat = base.startsWith('barco') && !ids.length ? (sc.tomas || 'lado,proa,aereo,agua,chimenea,popa,lejos,cubierta').split(',').map(x => 'barco:' + x)
      : ids.length
      ? ['cara:A', 'general', 'tres:B', 'lateral', 'cerca:A', 'contrapicado', 'tres:A', 'orbita', 'cara:B', 'medio']
      : ['general', 'lateral', 'orbita', 'aereo', 'zoom', 'contrapicado', 'medio'];
    const off = Math.floor(r() * pat.length);
    cam = pat[(k + off) % pat.length];
    if (ids.length) cam = cam.replace('A', pick(k)).replace('B', pick(k + 1));
    if (cam === base) cam = pat[(k + off + 1) % pat.length].replace('A', ids[0] || '').replace('B', ids[ids.length - 1] || '');
    if (base.startsWith('seguir') && k % 2 === 0) cam = base;
  }
  const res = camaraBase(cam, t - t0, t1 - t0, actores, k);
  const u = t - t0, p = clamp(u / Math.max(0.5, t1 - t0));
  if (DATA.vivo) {
    // empuje continuo hacia el sujeto (o alejamiento), como un dolly real
    const sg = k % 3 === 2 ? -1 : 1, f = 0.22 * sg * easeIO(p);
    for (let j = 0; j < 3; j++) res.pos[j] += (res.obj[j] - res.pos[j]) * f;
    // cámara en mano: pequeño temblor orgánico
    const h = 0.05;
    res.pos[0] += (Math.sin(t * 1.7) + Math.sin(t * 3.1) * 0.5) * h; res.pos[1] += (Math.sin(t * 2.3 + 1) + Math.sin(t * 4.3) * 0.4) * h * 0.7;
    res.obj[0] += Math.sin(t * 1.3 + 2) * h * 0.6; res.obj[1] += Math.sin(t * 1.9) * h * 0.5;
    res.fov = 42 - 9 * Math.exp(-u * 7) * (k > 0 ? 1 : 0);
  } else res.fov = 42 - 5 * Math.exp(-u * 5) * (k > 0 ? 1 : 0);
  res.corte = k > 0 ? u : 99; res.k = k;
  return res;
}
function camaraBase(c, t, dur, actores, k) {
  const p = t / Math.max(dur, 0.1);
  const [tipo, quien] = c.split(':');
  let pos, obj;
  const foco = quien && actores[quien] ? actores[quien].position : null;
  const fx = foco ? foco.x : 0, fz = foco ? foco.z : 0;
  switch (tipo) {
    case 'cerca': pos = [fx + Math.sin(t * 0.3) * 0.3, 2.3, fz + 5.4 - p * 0.8]; obj = [fx, 1.65, fz]; break;
    case 'cara': pos = [fx + Math.sin(t * 0.25) * 0.2, 2.35, fz + 4.6 - p * 0.5]; obj = [fx, 1.85, fz]; break;
    case 'general': pos = [Math.sin(t * 0.12) * 2, 4.2 - p * 0.6, 15 - p * 2.5]; obj = [0, 2.2, 0]; break;
    case 'aereo': pos = [Math.sin(t * 0.15) * 3, 11 - p * 2, 9]; obj = [0, 0.5, -1]; break;
    case 'lateral': pos = [7 - p * 1.5, 2.6, 6]; obj = [0, 1.5, 0]; break;
    case 'orbita': { const a = -0.6 + p * 1.3; pos = [Math.sin(a) * 9, 3, Math.cos(a) * 9]; obj = [0, 1.6, 0]; break; }
    case 'tres': { const sg = k % 2 ? 1 : -1; pos = [fx + sg * (3.4 - p * 0.4), 2.4, fz + 4.4 - p * 0.5]; obj = [fx, 1.7, fz]; break; }
    case 'seguir': pos = [fx, 2.8, fz + 8]; obj = [fx, 1.6, fz]; break;
    case 'contrapicado': pos = [Math.sin(t * 0.2) * 1, 0.6, 6.5 - p]; obj = [0, 2.8, 0]; break;
    case 'zoom': pos = [0, 2.4, 12 - p * 6]; obj = [0, 1.8, 0]; break;
    case 'cielo': pos = [0, 2, 8]; obj = [0, 2 + p * 6, -4]; break;
    case 'barco': {
      const B = mundo && mundo.props.find(o => o.userData.titanic);
      if (!B) { pos = [0, 3, 16]; obj = [0, 2, 0]; break; }
      const L = (x, y, z) => { const v = B.localToWorld(new THREE.Vector3(x, y, z)); return [v.x, v.y, v.z]; };
      const sg = (k % 2) ? 1 : -1;
      switch (quien || 'lado') {
        case 'lado': pos = L(2 - p * 3, 2.4, 21); obj = L(0, 1.8, 0); break;
        case 'proa': pos = L(14 - p * 2, 1.3, 7.5); obj = L(3, 2.2, 0); break;
        case 'popa': pos = L(-14 + p, 4, 8.5); obj = L(-1.5, 2, 0); break;
        case 'aereo': pos = L(5 - p * 3, 15, 11); obj = L(0, 0.8, 0); break;
        case 'agua': pos = L(9 - p * 3, 0.4, 11); obj = L(0.5, 2.6, 0); break;
        case 'lejos': pos = L(-5 + p * 3, 3, 36); obj = L(0, 2.2, 0); break;
        case 'chimenea': pos = L(2.6 - p * 1.5, 5.6, 3.2 * sg); obj = L(0.4, 3.4, 0); break;
        case 'cubierta': pos = L(5.2 - p * 2.5, 2.35, 0.95); obj = L(-2, 2.2, 0.2); break;
        case 'popa_cae': { const T = B.userData.titanic; const v = new THREE.Vector3(); T.popa.localToWorld(v.set(-3, 1.5, 0)); pos = L(-2 + p * 2, 2.2, 14); obj = [v.x, v.y, v.z]; break; }
        default: pos = L(2, 2.5, 14); obj = L(0, 2, 0);
      }
      break;
    }
    case 'medio': default: pos = [Math.sin(t * 0.22) * 1.2, 2.6, 8.4 - p * 1.4]; obj = [0, 1.7, 0];
  }
  return { pos, obj };
}

// ------------------------------------------------------------ UI 2D (tarjetas, subtítulos)
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function dibujarUI(g, sc, t, tg) {
  const ac = DATA.acento || '#ffd23f';
  // barra de progreso
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, W, 10); g.fillStyle = ac; g.fillRect(0, 0, W * tg / DATA.total, 10);
  // chip superior (como "STEP 1 · ...")
  if (sc.card) {
    const k = easeBack((t - 0.15) / 0.45);
    const partes = sc.card.split('·').map(s => s.trim());
    let ft = 44; g.font = ft + 'px InterBlack';
    const medir = () => g.measureText(partes[0].toUpperCase()).width + (partes[1] ? g.measureText(' · ' + partes[1].toUpperCase()).width : 0);
    while (medir() > 960 && ft > 26) { ft -= 2; g.font = ft + 'px InterBlack'; }
    const w1 = g.measureText(partes[0].toUpperCase()).width, w2 = partes[1] ? g.measureText(' · ' + partes[1].toUpperCase()).width : 0;
    const w = w1 + w2 + 56, x = W / 2 - w / 2, y = 150 - (1 - k) * 60;
    g.globalAlpha = clamp(k * 1.5);
    g.fillStyle = 'rgba(12,16,40,0.78)'; rr(g, x, y, w, 82, 20); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 2; g.stroke();
    g.textBaseline = 'middle'; g.textAlign = 'left';
    g.fillStyle = '#ffffff'; g.fillText(partes[0].toUpperCase(), x + 28, y + 43);
    if (partes[1]) { g.fillStyle = ac; g.fillText(' · ' + partes[1].toUpperCase(), x + 28 + w1, y + 43); }
    // rayitas debajo
    g.fillStyle = ac; for (let i = 0; i < 4; i++) g.fillRect(W / 2 - 70 + i * 38, y + 98, 26, 6);
    g.globalAlpha = 1;
  }
  // panel con número o texto grande
  if (sc.panel || sc.num) {
    const k = easeBack((t - 0.35) / 0.5);
    const y = 300 - (1 - k) * 80;
    let txt = sc.panel || '';
    if (sc.num) {
      const m = String(sc.num).match(/^([^\d]*)([\d\.,]+)(.*)$/);
      if (m) { const n = parseFloat(m[2].replace(/\./g, '').replace(',', '.')); const kk = easeOut((t - 0.4) / 1.8); const dec = (m[2].split(',')[1] || '').length; const v = (n * kk).toFixed(dec).split('.'); txt = m[1] + v[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (dec ? ',' + v[1] : '') + m[3]; }
      else txt = sc.num;
    }
    g.globalAlpha = clamp(k * 1.5);
    g.font = '120px Anton'; const w = Math.min(980, g.measureText(txt).width + 100);
    g.fillStyle = 'rgba(12,16,40,0.82)'; rr(g, W / 2 - w / 2, y, w, 200, 28); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.15)'; g.lineWidth = 2; g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    let tam = 120; while (g.measureText(txt).width > w - 60 && tam > 50) { tam -= 6; g.font = `${tam}px Anton`; }
    g.fillStyle = ac; g.fillText(txt, W / 2, y + (sc.sub ? 88 : 100));
    if (sc.sub) { g.font = '34px InterXB'; g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillText(sc.sub, W / 2, y + 160); }
    g.globalAlpha = 1;
  }
  dibujarStickers(g, sc, t);
  dibujarGolpes(g, sc, t);
  // subtítulos palabra a palabra
  const grupos = sc._grupos || [];
  let actual = null;
  for (let i = 0; i < grupos.length; i++) { const gi = grupos[i], fin = i + 1 < grupos.length ? grupos[i + 1][0][1] : gi[gi.length - 1][2] + 0.4; if (t >= gi[0][1] - 0.05 && t < fin) { actual = gi; break; } }
  if (actual) {
    const kk = easeBack((t - actual[0][1] + 0.05) / 0.2);
    const tam = 84 * (0.8 + 0.2 * kk);
    g.font = `${tam}px InterBlack`; g.textBaseline = 'middle'; g.textAlign = 'left';
    const esp = g.measureText(' ').width; const anchos = actual.map(w => g.measureText(w[0]).width);
    let lineas = [[]], acum = 0;
    actual.forEach((w, i) => { if (acum + anchos[i] > 940 && lineas[lineas.length - 1].length) { lineas.push([]); acum = 0; } lineas[lineas.length - 1].push(i); acum += anchos[i] + esp; });
    const y0 = 1450 - (lineas.length - 1) * tam * 0.58;
    lineas.forEach((idx, li) => {
      const tot = idx.reduce((s, i) => s + anchos[i], 0) + esp * (idx.length - 1); let x = W / 2 - tot / 2; const y = y0 + li * tam * 1.12;
      idx.forEach(i => {
        const [w, a, b] = actual[i]; const activa = t >= a - 0.02 && t < b + 0.06; const resal = actual[i][3];
        g.lineJoin = 'round'; g.lineWidth = 16; g.strokeStyle = 'rgba(0,0,0,0.9)'; g.strokeText(w, x, y - (activa ? 6 : 0));
        g.fillStyle = (activa || resal) ? ac : '#ffffff'; g.fillText(w, x, y - (activa ? 6 : 0)); x += anchos[i] + esp;
      });
    });
  }
  // marca
  g.font = '38px Anton'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = 'rgba(255,255,255,0.75)';
  g.fillText((DATA.corto || '').toUpperCase(), 50, 72);
}

// ------------------------------------------------------------ stickers (imágenes que aparecen al decir la palabra) y golpes de texto
const SLOTS = { izq: [250, 760], der: [830, 760], arriba: [540, 640], centro: [540, 880], abajo: [540, 1160], arribaizq: [250, 560], arribader: [830, 560], abajoizq: [250, 1120], abajoder: [830, 1120] };
function pintarIcono(g, e, tam, badge) {
  const ac = DATA.acento || '#ffd23f';
  if (String(e).startsWith('img:')) {
    const im = IMGS[e.slice(4)]; if (!im) return;
    const asp = im.width / im.height, w = tam * 1.9 * Math.min(1, asp), h = w / asp;
    g.save(); g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 40; g.shadowOffsetY = 14;
    g.fillStyle = '#fff'; g.fillRect(-w / 2 - 18, -h / 2 - 18, w + 36, h + 36 + 40); g.restore();
    g.drawImage(im, -w / 2, -h / 2, w, h); return;
  }
  if (badge) {
    const r = tam * 0.66;
    g.save(); g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 36; g.shadowOffsetY = 12;
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(0, 0, r, 0, 6.2832); g.fill(); g.restore();
    g.lineWidth = 12; g.strokeStyle = ac; g.beginPath(); g.arc(0, 0, Math.max(1, r - 6), 0, 6.2832); g.stroke();
  }
  g.font = `${Math.round(tam)}px "Noto Color Emoji"`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(e, 0, tam * 0.06);
}
function dibujarStickers(g, sc, t) {
  for (const st of sc.stickers || []) {
    const t0 = st.ini, t1 = st.fin !== undefined ? st.fin : t0 + (st.dur || 2.6);
    if (t < t0 || t > t1 + 0.3) continue;
    const kin = easeBack((t - t0) / 0.32), kout = t > t1 ? 1 - easeIO((t - t1) / 0.3) : 1, u = t - t0;
    const [cx, cy] = typeof st.pos === 'string' && st.pos.includes(',') ? st.pos.split(',').map(Number) : (SLOTS[st.pos || 'der'] || SLOTS.der);
    const tam = st.tam || 210, badge = st.badge !== 'no', anim = st.anim || 'pop', n = st.n || 1;
    const r = rng(Math.round(t0 * 1000) + 17);
    const items = [];
    if (anim === 'lluvia') {
      for (let k = 0; k < (st.n || 12); k++) { const x = 80 + r() * (W - 160), v = 700 + r() * 700, d = r() * 0.9, ph = r() * 6; if (u < d) { r(); continue; } items.push([x + Math.sin(u * 2 + ph) * 40, -150 + (u - d) * v, (u - d) * (r() - 0.5) * 3, (st.tam || 150) * (0.7 + r() * 0.5), false]); }
    } else if (anim === 'explota') {
      for (let k = 0; k < (st.n || 10); k++) { const a = k / (st.n || 10) * 6.2832 + r() * 0.4, R = (260 + r() * 260) * easeOut(u / 0.7); items.push([cx + Math.cos(a) * R, cy + Math.sin(a) * R * 1.2, Math.sin(u * 3 + k) * 0.2, (st.tam || 140) * kin * kout, false]); }
    } else if (anim === 'orbita') {
      for (let k = 0; k < (st.n || 6); k++) { const a = k / (st.n || 6) * 6.2832 + u * 1.4; items.push([cx + Math.cos(a) * 330, cy + Math.sin(a) * 200, 0, (st.tam || 130) * kin * kout, badge]); }
    } else if (anim === 'fila') {
      const paso = Math.min(200, 900 / Math.max(1, n - 1 || 1));
      for (let k = 0; k < n; k++) { const kk = easeBack((u - k * 0.12) / 0.3) * kout; if (kk <= 0) continue; items.push([cx + (k - (n - 1) / 2) * paso, cy, 0, tam * kk, badge]); }
    } else {
      const sac = anim === 'sacude' ? Math.sin(u * 40) * 0.12 * Math.exp(-u * 2) : 0;
      items.push([cx, cy + Math.sin(u * 2.4) * 12, Math.sin(u * 3) * 0.07 + sac + (st.rot || 0) * Math.PI / 180, tam * kin * kout, badge]);
    }
    for (const [x, y, rot, s2, bd] of items) {
      if (s2 <= 14) continue;
      g.save(); g.translate(x, y); g.rotate(rot); pintarIcono(g, st.e, s2, bd); g.restore();
    }
    if (st.txt && anim !== 'lluvia') {
      const k = kin * kout; g.save(); g.translate(cx, cy + (st.e.startsWith('img:') ? tam * 1.3 : tam * 0.85) + 20); g.scale(k, k);
      g.font = '56px InterBlack'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      g.lineWidth = 14; g.strokeStyle = 'rgba(0,0,0,0.92)'; g.strokeText(st.txt, 0, 0); g.fillStyle = st.color || '#ffffff'; g.fillText(st.txt, 0, 0); g.restore();
    }
  }
}
function dibujarGolpes(g, sc, t) {
  const ac = DATA.acento || '#ffd23f';
  for (const gl of sc.golpes || []) {
    const u = t - gl.ini, dur = gl.dur || 1.5; if (u < 0 || u > dur + 0.25) continue;
    const kin = clamp(u / 0.16), s = 2.3 - 1.3 * easeOut(kin) + 0.06 * Math.exp(-u * 6) * Math.sin(u * 40), a = u > dur ? 1 - (u - dur) / 0.25 : clamp(kin * 2);
    const y = gl.y || 860;
    g.save(); g.globalAlpha = a; g.translate(W / 2, y); g.rotate(((gl.rot !== undefined ? gl.rot : -4) * Math.PI) / 180); g.scale(s, s);
    let tam = gl.tam || 150; g.font = `${tam}px Anton`; while (g.measureText(gl.txt).width > 980 && tam > 60) { tam -= 6; g.font = `${tam}px Anton`; }
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = tam * 0.2; g.strokeStyle = '#000'; g.strokeText(gl.txt, 0, 0);
    g.fillStyle = gl.color || ac; g.fillText(gl.txt, 0, 0); g.restore();
  }
}

// ------------------------------------------------------------ montaje de cada escena
function montarEscena(i) {
  if (mundo) { scene.remove(mundo.root); }
  const sc = DATA.escenas[i];
  const root = new THREE.Group(); scene.add(root);
  const set = construirSet(sc.set || 'estudio', sc);
  root.add(set.g);
  scene.background = typeof set.fondo === 'string' ? col(set.fondo) : set.fondo;
  renderer.toneMappingExposure = set.expo || 1.05;
  scene.fog = set.niebla ? new THREE.Fog(set.niebla[0], set.niebla[1], set.niebla[2]) : null;
  const hemi = new THREE.HemisphereLight(set.hemiA, set.hemiB, set.luzAmb); root.add(hemi);
  const sol = new THREE.DirectionalLight(set.solCol, set.luzSol); sol.position.set(...set.solPos); sol.castShadow = true;
  sol.shadow.mapSize.set(1024, 1024); const sc2 = sol.shadow.camera; sc2.left = -10; sc2.right = 10; sc2.top = 10; sc2.bottom = -10; sc2.far = 40; sol.shadow.bias = -0.0008; root.add(sol);
  const relleno = new THREE.DirectionalLight('#ffffff', 0.9); relleno.position.set(0, 3, 10); root.add(relleno); mundo_relleno = relleno;
  // actores
  const actores = {};
  for (const [id, acc] of Object.entries(sc.actores || {})) {
    const def = Object.assign({ semilla: id.charCodeAt(0) }, DATA.personajes[id] || {});
    const p = crearPersonaje(def); p.scale.setScalar(def.escala || 1); root.add(p); actores[id] = p;
    p.userData.acc = acc; p.userData.base = { x: acc.length && acc[0].x0 !== undefined ? acc[0].x0 : 0, z: 0 };
    if (acc[0] && acc[0].pos) p.userData.base = { x: acc[0].pos[0], z: acc[0].pos[1] };
  }
  // multitud opcional
  const multitud = [];
  if (sc.multitud) {
    const r = rng(i * 13 + 5); const n = Math.min(sc.multitud, 40);
    const pieles = ['#f1c27d', '#c68642', '#8d5524', '#ffdbac', '#e0ac69'], ropas = ['#e74c3c', '#3498db', '#2ecc71', '#9b59b6', '#f39c12', '#1abc9c', '#ecf0f1', '#34495e'], estilos = ['corto', 'largo', 'gorra', 'calvo', 'coleta', 'rizado'];
    for (let k = 0; k < n; k++) {
      const def = { piel: pieles[k % 5], ropa: ropas[Math.floor(r() * 8)], estilo: estilos[Math.floor(r() * 6)], pelo: ['#2a1a10', '#6b3e1f', '#111', '#c9a15b'][Math.floor(r() * 4)], semilla: k + 3, gorra: ropas[Math.floor(r() * 8)], ...(sc.multitudDef || {}) };
      const p = crearPersonaje(def); const fila = Math.floor(k / 8), colm = k % 8;
      p.position.set(-5.6 + colm * 1.6 + (fila % 2) * 0.8 + (r() - 0.5) * 0.3, 0, -2.2 - fila * 1.6); p.scale.setScalar(0.85); root.add(p); multitud.push(p);
    }
  }
  // props
  const props = [];
  for (const pr of sc.props || []) {
    const o = crearProp(pr.nombre, pr); o.position.set(pr.x || 0, pr.y || 0, pr.z || 0); o.scale.setScalar(pr.escala || 1); if (pr.rot) o.rotation.y = pr.rot * Math.PI / 180; root.add(o);
    o.userData.def = pr; o.userData.base = o.position.clone(); props.push(o);
  }
  const fx = (sc.fx || []).map((f, j) => { const g = crearFX(f, i * 7 + j); root.add(g); return g; });
  mundo = { root, set, actores, props, fx, multitud, sc, flash: 0 };
}

function animarProp(o, t, dur) {
  animarProp0(o, t, dur); const d = o.userData.def;
  if (d.fin !== undefined && t > d.fin) { const k = 1 - easeIO((t - d.fin) / 0.3); if (k <= 0) o.visible = false; else o.scale.multiplyScalar(k); }
}
function animarProp0(o, t, dur) {
  const d = o.userData.def, b = o.userData.base; const anim = d.anim || ''; const t0 = d.ini || 0; const tau = t - t0;
  o.position.copy(b); o.visible = true;
  if (o.userData.titanic && anim !== 'parte' && anim !== 'restos') { hundirTitanic(o, 0, t); lucesTitanic(o, d.luces === undefined ? 1 : +d.luces); if (d.inclina) { o.userData.titanic.proa.rotation.z = o.userData.titanic.popa.rotation.z = 0; o.rotation.z = -d.inclina * Math.PI / 180; } }
  if (tau < 0 && anim) { if (['aparece', 'cae', 'crece'].includes(anim)) { o.visible = false; return; } }
  if (d.ini !== undefined && tau < 0) { o.visible = false; return; }
  const tt = Math.max(0, tau);
  const s0 = d.escala || 1;
  o.scale.setScalar(s0);
  if (d.ini !== undefined && !['aparece', 'crece', 'cae'].includes(anim) && tau < 0.45) o.scale.setScalar(s0 * easeBack(tau / 0.45));
  switch (anim) {
    case 'aparece': o.scale.setScalar(s0 * easeBack(tt / 0.5)); break;
    case 'crece': o.scale.setScalar(s0 * easeOut(tt / 2.5)); break;
    case 'flota': o.position.y = b.y + Math.sin(t * 1.6) * 0.25; o.rotation.y = (d.rot || 0) * Math.PI / 180 + Math.sin(t * 0.7) * 0.2; break;
    case 'gira': o.rotation.y = t * 0.8; break;
    case 'late': o.scale.setScalar(s0 * (1 + 0.12 * Math.abs(Math.sin(t * 3.2)))); o.rotation.y = Math.sin(t) * 0.3; break;
    case 'navega': o.position.x = b.x + tt * (d.vel || 0.6) * 0.25; o.position.y = b.y + Math.sin(t * 1.3) * 0.12; o.rotation.z = Math.sin(t * 1.1) * 0.03; break;
    case 'restos': { const T = o.userData.titanic; lucesTitanic(o, 0); if (!o.userData.oxido) { o.userData.oxido = true; const vistos = new Set(); o.traverse(m => { if (m.material && m.material.color && !vistos.has(m.material)) { vistos.add(m.material); m.material.color.multiply(new THREE.Color('#9a7560')); m.material.roughness = 1; } }); } T.proa.position.set(0, -0.55, 0); T.proa.rotation.set(0, 0, 0.04); T.popa.position.set(-2.2, -0.7, 2.4); T.popa.rotation.set(0.12, 0.55, -0.1); T.popa.scale.set(1, 0.75, 1.1); break; }
    case 'parte': { lucesTitanic(o, 1); hundirTitanic(o, clamp(tt / Math.max(1, (d.durh || dur - t0 - 0.3))), t); o.position.x = b.x; break; }
    case 'hunde': { const k = easeIO(tt / Math.max(1, dur - t0 - 0.5)); o.rotation.z = 0.5 * k + Math.sin(t) * 0.02; o.position.y = b.y - 4.5 * k * k; o.position.x = b.x + 0.5 * k; break; }
    case 'choca': { o.position.x = b.x + Math.min(tt, 2.5) * 1.2; if (tt > 2.5) { o.rotation.z = Math.sin((tt - 2.5) * 20) * 0.04 * Math.exp(-(tt - 2.5) * 2); } break; }
    case 'despega': { const k = Math.max(0, tt); o.position.y = b.y + Math.pow(k, 2) * 0.9; o.position.x = b.x + Math.sin(t * 30) * 0.03 * (k < 1 ? 1 : 0.3); break; }
    case 'cae': { const k = clamp(tt / 0.6); o.position.y = b.y + (1 - easeOut(k)) * 8; if (k >= 1) o.scale.setScalar(s0 * (1 + Math.sin(clamp((tt - 0.6) / 0.25) * Math.PI) * 0.12)); break; }
    case 'vuela': o.position.x = b.x + tt * (d.vel || 1.5); o.position.y = b.y + Math.sin(t * 2) * 0.3; o.children.forEach(c => { if (c.name.startsWith('ala')) c.rotation.x = Math.sin(t * 14) * 0.6 * (c.name === 'ala1' ? 1 : -1); }); break;
    case 'bombea': o.children.forEach(c => { if (c.name === 'balancin') c.rotation.z = Math.sin(t * 1.8) * 0.3; }); break;
    case 'reloj': o.children.forEach(c => { if (c.name === 'aguja') { c.rotation.z = -t * 6; c.position.set(Math.sin(t * 6) * 0.3, Math.cos(t * 6) * 0.3, 0.1); } if (c.name === 'aguja2') { c.rotation.z = -t * 0.5; c.position.set(Math.sin(t * 0.5) * 0.2, Math.cos(t * 0.5) * 0.2, 0.12); } }); break;
    case 'tiembla': o.position.x = b.x + Math.sin(t * 50) * 0.05; break;
    case 'sube': o.position.y = b.y + easeOut(tt / 1.2) * (d.alto || 2); o.rotation.y = t * 1.2; break;
    case 'explota': { if (tau >= 0) { const k = clamp(tau / 0.8); o.scale.setScalar(s0 * (1 + k * 0.4)); o.children.forEach((c, i) => { c.position.y += k * (i % 5) * 0.3; c.rotation.x = k * i; }); if (k >= 1) o.visible = false; } break; }
  }
}

// ------------------------------------------------------------ API
export async function iniciar(data, ancho, alto) {
  DATA = data; W = ancho || 1080; H = alto || 1920;
  await document.fonts.load('80px InterBlack'); await document.fonts.load('80px Anton'); await document.fonts.load('30px InterXB');
  glCanvas = document.createElement('canvas'); glCanvas.width = W; glCanvas.height = H;
  renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(W, H, false);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(42, W / H, 0.1, 2500);
  AGUA_TEX = await new THREE.TextureLoader().loadAsync('tex/waternormals.jpg'); AGUA_TEX.wrapS = AGUA_TEX.wrapT = THREE.RepeatWrapping;
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.3;
  composer = new EffectComposer(renderer); composer.setPixelRatio(1); composer.setSize(W, H);
  composer.addPass(new RenderPass(scene, camera));
  bloom = new UnrealBloomPass(new THREE.Vector2(W / 2, H / 2), 0.4, 0.4, 0.9); composer.addPass(bloom);
  composer.addPass(new OutputPass());
  out2d = document.getElementById('salida'); out2d.width = W; out2d.height = H; ctx = out2d.getContext('2d');
  // grupos de subtítulos
  for (const sc of DATA.escenas) sc._grupos = agrupar(sc.palabras || []);
  await document.fonts.load('100px "Noto Color Emoji"', '🧠');
  const fotos = new Set(); for (const sc of DATA.escenas) for (const st of sc.stickers || []) if (String(st.e).startsWith('img:')) fotos.add(st.e.slice(4));
  await Promise.all([...fotos].map(f => new Promise(res => { const im = new Image(); im.onload = () => { IMGS[f] = im; res(); }; im.onerror = () => { console.error('no carga ' + f); res(); }; im.src = 'img/' + f; })));
  window.renderFrame = renderFrame;
  return true;
}
function agrupar(pal) {
  const gr = []; let act = [];
  for (const p of pal) { act.push(p); const largo = act.reduce((s, x) => s + x[0].length + 1, 0); if (act.length >= 3 || largo > 16 || /[\.,;:\?\!…]$/.test(p[0])) { gr.push(act); act = []; } }
  if (act.length) gr.push(act); return gr;
}

export function renderFrame(tg) {
  // encontrar escena
  let i = DATA.escenas.findIndex(s => tg >= s.ini && tg < s.ini + s.dur); if (i < 0) i = DATA.escenas.length - 1;
  if (i !== escenaActual) { montarEscena(i); escenaActual = i; }
  const sc = DATA.escenas[i]; const t = tg - sc.ini;
  const env = DATA.env; const fi = Math.min(env.length - 1, Math.floor(tg * DATA.fps));
  const amp = clamp(env[fi] * 1.6);
  // actores
  for (const [id, p] of Object.entries(mundo.actores)) {
    const st = estadoActor(p.userData.acc, t, sc.dur, p.userData.base);
    p.position.set(st.x, 0, st.z); p.rotation.y = st.rotY;
    const habla = (sc.habla === id || st.accion === 'habla' && sc.habla !== 'nadie' && (!sc.habla || sc.habla === id)) ? amp : 0;
    posar(p, st, t, tg, habla);
  }
  mundo.multitud.forEach((p, k) => { posar(p, { accion: sc.multitudAccion || 'quieto', tau: t + k * 0.13, expr: sc.multitudExpr }, t, tg + k, 0); });
  mundo.props.forEach(o => animarProp(o, t, sc.dur));
  mundo.fx.forEach(f => animarFX(f, t));
  if (mundo.set.g.userData.water) mundo.set.g.userData.water.material.uniforms.time.value = tg * 0.6;
  if (mundo.set.g.userData.agua) { const a = mundo.set.g.userData.agua; const pos = a.geometry.attributes.position; for (let k = 0; k < pos.count; k++) { const x = pos.getX(k), y = pos.getY(k); pos.setZ(k, Math.sin(x * 0.35 + t * 1.6) * 0.18 + Math.cos(y * 0.3 + t * 1.2) * 0.15); } pos.needsUpdate = true; a.geometry.computeVertexNormals(); }
  if (mundo.set.g.userData.bokeh) mundo.set.g.userData.bokeh.forEach(m => { m.material.opacity = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(tg * 0.8 + m.userData.fase)); m.position.y += 0; });
  if (mundo.set.g.userData.alarma) mundo.set.g.userData.alarma.intensity = 20 + 30 * (0.5 + 0.5 * Math.sin(t * 6));
  if (mundo.set.g.userData.cerebro) { const c = mundo.set.g.userData.cerebro; c.rotation.y = t * 0.3; c.scale.setScalar(3.2 * (1 + 0.03 * Math.sin(t * 3))); }
  if (mundo.set.g.userData.nubes) mundo.set.g.userData.nubes.forEach((n, k) => n.position.x = -8 + k * 5 + t * 0.3);
  // cámara
  const cm = camaraEn(sc, t, sc.dur, mundo.actores);
  if (Math.abs(camera.fov - cm.fov) > 0.01) { camera.fov = cm.fov; camera.updateProjectionMatrix(); }
  // sacudida
  let shake = 0; if (sc.sacudida !== undefined && t >= sc.sacudida) shake = Math.exp(-(t - sc.sacudida) * 2.5) * 0.25;
  for (const gl of sc.golpes || []) if (t >= gl.ini && t < gl.ini + 0.6) shake = Math.max(shake, Math.exp(-(t - gl.ini) * 7) * 0.14);
  camera.position.set(cm.pos[0] + Math.sin(t * 37) * shake, cm.pos[1] + Math.cos(t * 41) * shake, cm.pos[2]);
  camera.lookAt(cm.obj[0], cm.obj[1], cm.obj[2]);
  if (mundo_relleno) { mundo_relleno.position.copy(camera.position).add(new THREE.Vector3(1.5, 2, 0)); mundo_relleno.target.position.set(cm.obj[0], cm.obj[1], cm.obj[2]); mundo_relleno.target.updateMatrixWorld(); }
  composer.render();
  // composición 2D
  ctx.drawImage(glCanvas, 0, 0);
  if (DATA.vivo) {
    const uu = i > 0 ? Math.min(cm.corte, t) : cm.corte, fuerza = uu < 0.16 ? Math.pow(1 - uu / 0.16, 1.5) : 0;
    if (fuerza > 0) {
      const dir = (cm.k + i) % 2 ? 1 : -1;
      for (let j = 1; j <= 5; j++) { ctx.globalAlpha = 0.22 * fuerza; ctx.drawImage(glCanvas, dir * j * 38 * fuerza, 0); }
      ctx.globalAlpha = 1;
    }
  }
  // viñeta
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.75); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.45)'); ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  // rayos (tormenta eléctrica 2D)
  if (sc.rayos) {
    const per = 0.9, b = Math.floor(t / per), rr2 = rng(b * 7919 + i * 31), o = rr2() * 0.5, dt = t - b * per - o;
    if (dt >= 0 && dt < 0.28 && rr2() < 0.85) {
      const al = (dt < 0.06 || (dt > 0.12 && dt < 0.18)) ? 1 : 0.35;
      ctx.fillStyle = `rgba(190,200,255,${0.22 * al})`; ctx.fillRect(0, 0, W, H);
      const dib = (x, y, len, ancho) => { ctx.beginPath(); ctx.moveTo(x, y); let yy = y, xx = x; while (yy < y + len) { xx += (rr2() - 0.5) * 120; yy += 40 + rr2() * 50; ctx.lineTo(xx, yy); } ctx.stroke(); };
      const x0 = 150 + rr2() * (W - 300);
      ctx.save(); ctx.strokeStyle = `rgba(230,235,255,${al})`; ctx.shadowColor = '#9fb4ff'; ctx.shadowBlur = 30; ctx.lineWidth = 7; dib(x0, 0, 500 + rr2() * 500, 7); ctx.lineWidth = 3; dib(x0 + (rr2() - 0.5) * 200, 100, 300 + rr2() * 300, 3); ctx.restore();
    }
  }
  // flash
  if (sc.flash !== undefined && t >= sc.flash && t < sc.flash + 0.6) { ctx.fillStyle = `rgba(255,255,255,${0.9 * (1 - (t - sc.flash) / 0.6)})`; ctx.fillRect(0, 0, W, H); }
  dibujarUI(ctx, sc, t, tg);
  // transición entre escenas (barrido)
  const TT = DATA.vivo ? 0.22 : 0.35;
  if (i > 0 && t < TT) { const k = easeIO(t / TT); ctx.fillStyle = DATA.acento || '#ffd23f'; ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(-0.2); ctx.fillRect(-W * 1.5 + k * W * 3, -H, W * 0.6, H * 2); ctx.restore(); }
  if (i === DATA.escenas.length - 1 && t > sc.dur - 1) { ctx.fillStyle = `rgba(0,0,0,${clamp(t - (sc.dur - 1))})`; ctx.fillRect(0, 0, W, H); }
  if (tg < 0.4) { ctx.fillStyle = `rgba(0,0,0,${1 - tg / 0.4})`; ctx.fillRect(0, 0, W, H); }
}
