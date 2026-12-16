// Modelos detallados: Titanic (se parte en dos), iceberg realista, bote salvavidas.
import * as THREE from 'three';

const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: o.r ?? 0.7, metalness: o.m ?? 0, emissive: o.e ?? '#000000', emissiveIntensity: o.ei ?? 1, flatShading: !!o.flat });
function box(w, h, d, m) { const x = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); x.castShadow = true; x.receiveShadow = true; return x; }
function at(o, x, y, z) { o.position.set(x, y, z); return o; }

// silueta del casco vista desde arriba (x = largo, y = ancho), proa en +x
function perfil(x0, x1) {
  const L = 6.2, B = 0.72;
  const ancho = x => {
    if (x > 3.6) { const k = (x - 3.6) / (L - 3.6); return B * Math.sqrt(Math.max(0, 1 - k * k)) * (1 - 0.15 * k); }
    if (x < -4.6) { const k = (-4.6 - x) / (L - 4.6 - 0.4); return B * Math.sqrt(Math.max(0.0, 1 - k * k * 0.85)); }
    return B;
  };
  const s = new THREE.Shape(); const N = 28; const pts = [];
  for (let i = 0; i <= N; i++) { const x = x0 + (x1 - x0) * i / N; pts.push([x, ancho(x)]); }
  s.moveTo(pts[0][0], -pts[0][1]);
  for (const [x, w] of pts) s.lineTo(x, -w);
  for (let i = pts.length - 1; i >= 0; i--) s.lineTo(pts[i][0], pts[i][1]);
  s.closePath();
  return { s, ancho };
}
function casco(x0, x1, y0, h, m) {
  const { s } = perfil(x0, x1);
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 6 });
  g.rotateX(-Math.PI / 2); g.translate(0, y0, 0);
  const me = new THREE.Mesh(g, m); me.castShadow = true; me.receiveShadow = true; return me;
}

export function crearTitanic(op = {}) {
  const root = new THREE.Group();
  const XC = -1.15; // punto de ruptura (entre la 3.ª y 4.ª chimenea)
  const proa = new THREE.Group(), popa = new THREE.Group();
  root.add(proa, popa);
  const negro = M('#141419', { r: 0.45, m: 0.2 }), rojo = M('#7a1a14', { r: 0.6 }), blanco = M('#f2efe6', { r: 0.55 }),
    madera = M('#b48a5a', { r: 0.8 }), ocre = M('#d0892c', { r: 0.5 }), gris = M('#2b2b30');
  const luz = M('#ffdf9a', { e: '#ffc861', ei: 1.4 }), luzCasco = M('#ffe7b0', { e: '#ffcf70', ei: 2 });
  const luces = [luz, luzCasco];
  const lado = x => x >= XC ? proa : popa;
  for (const [x0, x1, g] of [[XC, 6.2, proa], [-6.2 + 0.4, XC, popa]]) {
    g.add(casco(x0, x1, -0.7, 0.75, rojo));
    g.add(casco(x0, x1, 0.05, 1.45, negro));
    g.add(casco(x0 + (g === proa ? 0 : 0.05), x1 - (g === proa ? 0.05 : 0), 1.5, 0.04, madera));
  }
  // franja blanca superior del casco
  for (const g of [proa, popa]) { const x0 = g === proa ? XC : -5.7, x1 = g === proa ? 5.6 : XC; g.add(at(box(x1 - x0, 0.06, 1.46, blanco), (x0 + x1) / 2, 1.45, 0)); }
  // ojos de buey: dos filas con InstancedMesh por lado
  const ojo = new THREE.BoxGeometry(0.05, 0.05, 0.02);
  for (const g of [proa, popa]) {
    const pos = [];
    for (let fila = 0; fila < 3; fila++) for (let x = -5.3; x < 5.4; x += 0.16) {
      if ((g === proa) !== (x >= XC)) continue; if (Math.abs(x - XC) < 0.08) continue;
      const { ancho } = perfil(-6, 6); const w = ancho(x); if (w < 0.45) continue;
      const y = 0.55 + fila * 0.3; if (((x * 37 + fila * 11) % 1 + 1) % 1 < 0.12) continue;
      pos.push([x, y, w + 0.012], [x, y, -w - 0.012]);
    }
    const im = new THREE.InstancedMesh(ojo, luzCasco, pos.length); const m4 = new THREE.Matrix4();
    pos.forEach((p, i) => { m4.makeTranslation(p[0], p[1], p[2]); im.setMatrixAt(i, m4); }); g.add(im);
  }
  // superestructura escalonada
  const cubierta = (x0, x1, y, h, w) => { for (const [a, b] of [[x0, Math.min(x1, XC)], [Math.max(x0, XC), x1]]) { if (b - a < 0.05) continue; const gg = lado((a + b) / 2); gg.add(at(box(b - a, h, w, blanco), (a + b) / 2, y + h / 2, 0)); for (let x = a + 0.1; x < b - 0.05; x += 0.2) for (const s of [-1, 1]) gg.add(at(box(0.06, h * 0.3, 0.01, luz), x, y + h * 0.55, s * (w / 2 + 0.006))); } };
  cubierta(-3.9, 3.3, 1.5, 0.34, 1.3);
  cubierta(-3.4, 2.9, 1.84, 0.3, 1.18);
  cubierta(-2.6, 2.7, 2.14, 0.26, 1.0);
  proa.add(at(box(0.5, 0.25, 1.1, blanco), 2.85, 2.53, 0)); // puente de mando
  for (const s of [-1, 1]) proa.add(at(box(0.18, 0.18, 0.2, blanco), 2.85, 2.5, s * 0.66));
  // chimeneas (inclinadas hacia popa)
  const chim = (x) => { const g = lado(x); const c = new THREE.Group(); const cil = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.24, 1.55, 20), ocre); cil.scale.z = 0.8; cil.castShadow = true; at(cil, 0, 0.78, 0); c.add(cil); const t = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.215, 0.32, 20), negro); t.scale.z = 0.8; at(t, 0, 1.43, 0); c.add(t); c.position.set(x, 2.4, 0); c.rotation.z = 0.1; g.add(c); return c; };
  const chimeneas = [2.15, 0.85, -0.45, -1.75].map(chim);
  // mástiles y cables
  const mastil = (x, h) => { const g = lado(x); const m = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, h, 6), madera); at(m, x, 1.5 + h / 2, 0); m.rotation.z = 0.1; g.add(m); return [x - Math.sin(0.1) * h / 2 * 2, 1.5 + h]; };
  const m1 = mastil(4.3, 3.7), m2 = mastil(-4.0, 3.4);
  const cable = new THREE.LineBasicMaterial({ color: '#555' });
  const linea = (a, b, g) => { const ge = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...a), new THREE.Vector3(...b)]); g.add(new THREE.Line(ge, cable)); };
  linea([m1[0], m1[1], 0], [5.9, 1.55, 0], proa); linea([m2[0], m2[1], 0], [-5.6, 1.55, 0], popa);
  linea([m1[0], m1[1] - 0.2, 0], [m2[0], m2[1] - 0.2, 0], proa);
  // botes salvavidas
  for (const x of [2.4, 2.05, 1.7, 1.35, -2.1, -2.45, -2.8, -3.15]) for (const s of [-1, 1]) lado(x).add(at(box(0.28, 0.09, 0.12, blanco), x, 2.2, s * 0.6));
  // luces de cubierta (puntos que brillan)
  const pl = new THREE.PointLight('#ffcf80', 6, 6, 1.5); at(pl, 1.5, 2.6, 0.9); proa.add(pl);
  const pl2 = new THREE.PointLight('#ffcf80', 5, 6, 1.5); at(pl2, -2.5, 2.4, 0.9); popa.add(pl2);
  root.userData.titanic = { proa, popa, XC, luces, focos: [pl, pl2], chimeneas };
  return root;
}

// hundimiento: k va de 0 a 1 a lo largo de la escena
//  0-.45 la proa se inclina y baja · .45 se apagan las luces · .55 se parte · .55-1 la popa se pone vertical y se hunde
export function hundirTitanic(o, k, t) {
  const T = o.userData.titanic; if (!T) return;
  const { proa, popa, XC } = T;
  const piv = new THREE.Vector3(XC, 0.6, 0);
  const rotar = (g, ang, dy, dx) => { g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); g.position.sub(piv); g.position.applyAxisAngle(new THREE.Vector3(0, 0, 1), ang); g.position.add(piv); g.rotation.z = ang; g.position.y += dy; g.position.x += dx || 0; };
  const e = x => x * x * (3 - 2 * x), c = (x, a, b) => Math.max(0, Math.min(1, (x - a) / (b - a)));
  const inclin = -0.13 * e(c(k, 0, 0.5)) - 0.05 * e(c(k, 0.5, 0.56));
  const baja = -1.0 * e(c(k, 0, 0.55));
  if (k < 0.56) { rotar(proa, inclin, baja); rotar(popa, inclin, baja); }
  else {
    const u = c(k, 0.56, 1);
    rotar(proa, inclin - 0.5 * e(c(u, 0, 0.4)), baja - 5 * e(c(u, 0, 0.5)), 0.6 * u);
    // la popa vuelve a caer, luego se levanta vertical y se hunde
    const ang = e(c(u, 0.05, 0.4)) * 1.25 - 0.12 * Math.exp(-u * 10);
    rotar(popa, -ang, baja - 0.4 * e(c(u, 0, 0.3)) - 6.5 * Math.pow(c(u, 0.45, 1), 1.6), 0);
  }
  // luces: parpadean y se apagan
  let L = 1; if (k > 0.4 && k < 0.5) L = (Math.sin(t * 40) > 0.2 ? 1 : 0.15) * (1 - (k - 0.4) * 6); else if (k >= 0.5) L = 0;
  T.luces.forEach((m, i) => m.emissiveIntensity = (i ? 2 : 1.4) * L); T.focos.forEach(f => f.intensity = 6 * L);
}
export function lucesTitanic(o, L) { const T = o.userData.titanic; if (!T) return; T.luces.forEach((m, i) => m.emissiveIntensity = (i ? 2 : 1.4) * L); T.focos.forEach(f => f.intensity = 6 * L); }

function ruido3(x, y, z, s) { return Math.sin(x * 1.7 + s) * Math.cos(y * 2.3 - s) * 0.5 + Math.sin(z * 2.9 + x * 1.3 + s * 2) * 0.3 + Math.cos(y * 5.1 + z * 3.7) * 0.15; }
export function crearIceberg(op = {}) {
  const g = new THREE.Group(); const s = op.semilla || 1.7;
  const geo = new THREE.IcosahedronGeometry(1, 4); const p = geo.attributes.position; const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const n = 1 + 0.32 * ruido3(v.x * 2, v.y * 2, v.z * 2, s); v.multiplyScalar(n); v.y *= v.y > 0 ? 1.7 : 1.1; v.x *= 1.4; p.setXYZ(i, v.x, v.y, v.z); }
  geo.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ color: '#eaf6ff', roughness: 0.35, metalness: 0, flatShading: true, emissive: '#3b6f9a', emissiveIntensity: 0.12 });
  const ice = new THREE.Mesh(geo, m); ice.scale.setScalar(1.6); ice.position.y = 0.6; ice.castShadow = true; g.add(ice);
  const sub = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#7fd0f0', roughness: 0.3, transparent: true, opacity: 0.5, flatShading: true })); sub.scale.set(2.6, 1.5, 2.4); sub.position.y = -1.4; g.add(sub);
  return g;
}
export function crearBote(op = {}) {
  const g = new THREE.Group(); const b = M('#efe9dc'), mad = M('#9b6b3c');
  const h = box(1.2, 0.28, 0.5, b); h.position.y = 0.1; g.add(h); g.add(at(box(1.1, 0.04, 0.42, mad), 0, 0.25, 0));
  const pieles = ['#f1c27d', '#c68642', '#ffdbac'], ropas = ['#2c3e50', '#7f1d1d', '#5d4037', '#1b2a4a'];
  for (let i = 0; i < (op.n || 5); i++) { const x = -0.45 + i * 0.22; g.add(at(box(0.13, 0.24, 0.14, M(ropas[i % 4])), x, 0.4, (i % 2) * 0.12 - 0.06)); g.add(at(box(0.11, 0.11, 0.11, M(pieles[i % 3])), x, 0.58, (i % 2) * 0.12 - 0.06)); }
  return g;
}
