/* « Le verset en vol » pour l'enregistrement en direct.

   Les mots de la page sont posés l'un après l'autre sur une trajectoire
   organique (spirales d'or, hélices, arcs de Fibonacci…), en vrai volume 3D.
   La caméra vole au-dessus du fil et cadre le mot que la voix récite sur la
   ligne d'or basse du cadre (1/φ de la hauteur). Elle avance au rythme du
   curseur de lecture fourni par le suivi de la voix : quand la récitation
   accélère, le vol accélère, et les mots suivants arrivent devant.

   Le module dessine l'image complète (ciel, Terre, Lune, Soleil, fil, mots,
   optique) dans le contexte 2D de la vidéo ; l'application ajoute ensuite
   ses textes (traduction, référence, signature). */
import { createVerseGL } from './vol-gl.mjs';
import { MONDES, ORDRE, terrain } from './vol-monde.mjs';

export { MONDES, ORDRE };

const PHI = (1 + Math.sqrt(5)) / 2, GA = Math.PI * (3 - Math.sqrt(5)), TAU = Math.PI * 2;
const B_LOG = Math.log(PHI) / (Math.PI / 2);   // spirale d'or : ×φ par quart de tour
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const rotAround = (v, ax, an) => { const c = Math.cos(an), s = Math.sin(an); return add(add(mul(v, c), mul(cross(ax, v), s)), mul(ax, dot(ax, v) * (1 - c))); };
const Y = [0, 1, 0], Z = [0, 0, 1];
const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const smooth = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };

const GAP = 0.34, LEAD = 5, TAIL = 9;
const CUT = 30;          // au-delà de cette distance sur le fil, la caméra coupe au lieu de voler
const RIG = [[-2.4, 1 / 9], [-1.2, 2 / 9], [0, 3 / 9], [1.2, 2 / 9], [2.4, 1 / 9]];
const AHEAD = 6;        // mots déjà visibles devant la voix
const BEHIND = 90;      // au-delà, les volumes des mots passés sont libérés

/* Les 20 trajectoires du tableau « Le verset en vol », numérotées de 1 à 20.
   Chacune : F(t) pour t de 0 à 1 (mise à l'échelle pour porter la page),
   l'orientation des lettres (up), et la caméra dans le repère du mot lu :
   o = [le long du fil, vers le haut des lettres, face aux lettres]. */
const VARS = [
  { up: 'flat', F: (t) => { const th = t * 4.6 * Math.PI; const r = Math.exp(B_LOG * th); return [r * Math.cos(th), 0, r * Math.sin(th)]; }, o: [-1.2, -0.6, 6.2], ahead: 1.2 },
  { up: 'Y', F: (t) => { const th = t * 6 * Math.PI; return [Math.cos(th), th / (TAU * PHI), Math.sin(th)]; }, o: [-2.4, 0.9, 4.6], ahead: 2.4, orbit: [0.35, 0.21] },
  { up: 'Y', F: (t) => { const th = t * 5 * Math.PI; const r = Math.pow(PHI, th / TAU); return [r * Math.cos(th), th * 0.18, r * Math.sin(th)]; }, o: [-3, 1.6, 3.6], ahead: 2.6 },
  { up: 'Y', F: (t) => [Math.sin(t * TAU * 2) * 0.12, Math.sin(t * TAU * 2 * PHI) * 0.05, -t], o: [-3, 1.0, 3.4], ahead: 2.6 },
  { up: 'bank', bank: 2.6, F: (t) => [Math.sin(t * 3 * Math.PI) * 0.09, Math.sin(t * 5 * Math.PI) * 0.015, -t], o: [-3.2, 1.2, 3.1], ahead: 2.8 },
  { up: 'axisZ', F: (t) => { const th = t * 5 * Math.PI; const r = Math.pow(PHI, -th / Math.PI) * 1.2 + 0.25; return [r * Math.cos(th), r * Math.sin(th), -t * 1.6]; }, o: [-2.2, 0.2, 3.8], ahead: 1.8, worldUp: 0 },
  { up: 'radialZ', F: (t) => { const th = t * 4 * Math.PI; const r = Math.exp(B_LOG * th * 0.5); return [r * Math.cos(th), r * Math.sin(th), th * 0.08]; }, o: [-2.6, 1.0, 4.2], ahead: 2 },
  { up: 'Y', F: (t) => { const u = t * TAU * 1.25 - Math.PI / 2; const d = 1 + Math.sin(u) ** 2; return [Math.cos(u) / d, Math.sin(2 * u) * 0.18, Math.sin(u) * Math.cos(u) / d]; }, o: [-3.4, 2.1, 3.2], ahead: 2.4 },
  { up: 'radialY', F: (t) => { const u = t * TAU; const r = 2 + Math.cos(3 * u); return [r * Math.cos(2 * u), Math.sin(3 * u) * 1.1, r * Math.sin(2 * u)]; }, o: [-2.8, 1.1, 4.4], ahead: 2.2 },
  { up: 'Y', F: (t) => { const u = t * Math.PI * 0.62; return [Math.sin(3 * u), Math.sin(5 * u + Math.PI / PHI) * 0.6, Math.sin(8 * u) * 0.9]; }, o: [-3, 1.5, 4], ahead: 2.2, orbit: [0.4, 0.13] },
  { up: 'roll', roll: TAU / (PHI * 8), F: (t) => [Math.sin(t * TAU) * 0.03, Math.sin(t * TAU * PHI) * 0.02, -t], o: [-3, 0.6, 3.1], ahead: 2.4 },
  { up: 'Y', F: (t) => [Math.sin(t * 6 * Math.PI) * 0.16, t * 0.55, Math.cos(t * 6 * Math.PI) * 0.05], o: [0, 0.4, 7], ahead: 1.2, orbit: [0.3, 0.08] },
  { up: 'flat', tilt: 0.5, F: fibArcs, o: [-1.8, -0.4, 6.4], ahead: 1.4 },
  { up: 'flatXY', F: (t) => { const th = t * TAU * 0.92; const r = Math.cos(5 * th / 2) * 0.8 + 1.1; return [r * Math.cos(th), r * Math.sin(th), 0]; }, o: [-1, -0.3, 6.6], ahead: 1.1 },
  { up: 'flat', F: (t) => [Math.sin(t * 4 * Math.PI) * 0.07, Math.sin(t * 13 * Math.PI) * 0.006, -t], o: [-0.6, -3.8, 1.3], ahead: 0.9 },
  { up: 'flat', F: (t) => [Math.sin(t * TAU * 1.6) * 0.12 + Math.sin(t * TAU * PHI * 2) * 0.04, 0, -t], o: [-0.6, -0.4, 10], ahead: 1, worldUp: 0 },
  { up: 'radialY', breathe: 1, F: (t) => { const th = t * 5 * Math.PI; return [Math.cos(th), th / (TAU * PHI * 1.3), Math.sin(th)]; }, o: [-2.4, 0.9, 4.4], ahead: 2.2 },
  { up: 'flat', tilt: 0.35, F: (t) => { const th = t * 3.4 * Math.PI + 0.3; const r = Math.exp(B_LOG * th * 0.7); return [r * Math.cos(th), 0, r * Math.sin(th)]; }, o: [-1.8, -0.6, 6.2], ahead: 1.6, orbit: [0.9, 0.08] },
  { up: 'twist', F: (t) => { const a = t * Math.PI * 0.9; return [Math.cos(a) * 1.0, Math.sin(t * TAU * PHI) * 0.08, -Math.sin(a) * 1.0]; }, o: [-3.2, 1.1, 3.2], ahead: 2.6, worldUp: 1 },
  { up: 'Y', F: (t) => { const th = t * 4.2 * Math.PI; const r = Math.pow(PHI, th / Math.PI) * 0.6; return [r * Math.cos(th), th * 0.5, r * Math.sin(th)]; }, o: [-2.6, 1.4, 4], ahead: 2.4, breatheCam: 1, orbit: [0.5, 0.11] },
  /* 21 à 25 : trajectoires « couloir », faites pour les paysages. Elles avancent
     vers -z à altitude constante ; le relief, la rivière et la mer suivent le fil. */
  { up: 'Y', couloir: 1, F: (t) => [Math.sin(t * TAU * 1.25) * 0.07, 0, -t], o: [-3, 1.0, 3.4], ahead: 2.6 },
  { up: 'Y', couloir: 1, F: (t) => [Math.sin(t * TAU) * 0.04, 0, -t], o: [-0.4, 0.5, 6.6], ahead: 1.3 },
  { up: 'bank', bank: 2.2, couloir: 1, F: (t) => [Math.sin(t * 3 * Math.PI) * 0.09, 0, -t], o: [-3.2, 1.2, 3.1], ahead: 2.8 },
  { up: 'Y', couloir: 1, F: (t) => [Math.sin(t * TAU * 0.75 + 0.6) * 0.08, 0, -t], o: [-2.6, 2.5, 4.4], ahead: 2.4, worldUp: 0.6 },
  { up: 'Y', couloir: 1, F: (t) => [Math.sin(t * TAU * 1.5) * 0.05 + Math.sin(t * TAU * 0.5) * 0.05, 0, -t], o: [-3.4, -0.25, 3.0], ahead: 2.6, worldUp: 0.5 },
];
export const COULOIRS = [21, 22, 23, 24, 25];

/* La trajectoire tirée au hasard, celle de l'application : jamais deux fois la
   même, toujours réglée sur le nombre d'or. Le fil avance vers -z en ondulant ;
   ses ondulations s'emboîtent comme les notes d'un accord : chaque longueur
   d'onde vaut la précédente divisée par φ, chaque amplitude la précédente
   divisée par φ³. La plus grande amplitude est bornée pour que le virage le
   plus serré garde un rayon d'au moins RAYON (largeurs de mot) : la caméra
   n'a donc jamais de virage brusque à négocier. Elle se tient un peu en avant
   de la voix et regarde vers l'arrière : le mot lu est au premier plan et les
   mots déjà récités s'éloignent derrière lui en une traînée d'or. */
const RAYON = 16;
export function hasard(alea, TOTAL, plat) {
  const r = rng((alea >>> 0) * 2654435761 + 97);
  const onde = (amp) => {
    const l0 = 80 + r() * 70;                       // plus grande longueur d'onde, en largeurs de mot
    // courbure de la somme <= somme des A_k (2π/λ_k)² = A0 (2π/λ0)² (1 + 1/φ + 1/φ²) = 2 A0 (2π/λ0)²
    const A0 = amp * (l0 / TAU) ** 2 / (2 * RAYON);
    const ph = [r() * TAU, r() * TAU, r() * TAU];
    return (s) => { let x = 0; for (let k = 0; k < 3; k++) x += (A0 / PHI ** (3 * k)) * Math.sin(TAU * s * PHI ** k / l0 + ph[k]); return x; };
  };
  const X = onde(0.55 + r() * 0.45), Yw = plat ? () => 0 : onde((0.3 + r() * 0.3) / PHI);
  const side = 4.3 + r() * 0.9, haut = side / PHI ** 3 * (0.8 + r() * 0.7), avant = side * (0.55 + r() * 0.2);   // caméra presque de face : on lit d'abord
  return {
    up: 'Y', couloir: 1, alea: 1, worldUp: 0.5,
    F: (t) => [X(t * TOTAL), Yw(t * TOTAL), -t * TOTAL],
    o: [avant, haut, side], ahead: -side * (0.3 + r() * 0.12),
  };
}

// Quarts de cercle aux rayons de Fibonacci (1, 1, 2, 3, 5, 8, 13), à plat.
function fibArcs(t) {
  const R = [1, 1, 2, 3, 5, 8, 13];
  const tot = R.reduce((a, b) => a + b, 0);
  let x = tot * t, cx = 0, cz = 0, ang = 0, px = 0, pz = 0;
  for (let k = 0; k < R.length; k++) {
    const r = R[k];
    if (k > 0) { // nouveau centre : on garde la continuité
      cx = px - r * Math.cos(ang); cz = pz - r * Math.sin(ang);
    } else { cx = 0; cz = 0; px = r; pz = 0; }
    const span = Math.min(1, x / r);
    const a = ang + span * Math.PI / 2;
    px = cx + r * Math.cos(a); pz = cz + r * Math.sin(a);
    if (x <= r) return [px, 0, pz];
    x -= r; ang += Math.PI / 2;
  }
  return [px, 0, pz];
}

const STAR_COLORS = [[170, 196, 255], [255, 214, 160], [235, 240, 255], [255, 246, 228]];
function starSprite(rgb, spikes) {
  const S = 64, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d'), h = S / 2;
  const col = (a) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;
  let gr = x.createRadialGradient(h, h, 0, h, h, h);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.05, 'rgba(255,255,255,0.95)');
  gr.addColorStop(0.11, col(0.55));
  gr.addColorStop(0.26, col(0.12));
  gr.addColorStop(0.55, col(0.03));
  gr.addColorStop(1, col(0));
  x.fillStyle = gr; x.fillRect(0, 0, S, S);
  if (spikes) {
    x.globalCompositeOperation = 'lighter';
    for (const [dx, dy, l] of [[1, 0, 1], [0, 1, 1], [0.7071, 0.7071, 0.45], [-0.7071, 0.7071, 0.45]]) {
      const sg = x.createLinearGradient(h - dx * h * l, h - dy * h * l, h + dx * h * l, h + dy * h * l);
      sg.addColorStop(0, col(0)); sg.addColorStop(0.5, col(0.5)); sg.addColorStop(1, col(0));
      x.strokeStyle = sg; x.lineWidth = 0.9;
      x.beginPath(); x.moveTo(h - dx * h * l, h - dy * h * l); x.lineTo(h + dx * h * l, h + dy * h * l); x.stroke();
    }
  }
  return c;
}
const SPR = STAR_COLORS.map((c) => starSprite(c, false));
const SPIKE = STAR_COLORS.map((c) => starSprite(c, true));
const GOLD_SPR = starSprite([255, 206, 130], false);
function sunSprite(S) {
  const c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d'), h = S / 2;
  let gr = x.createRadialGradient(h, h, 0, h, h, h);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.035, 'rgba(255,252,240,1)');
  gr.addColorStop(0.07, 'rgba(255,226,170,0.55)'); gr.addColorStop(0.2, 'rgba(255,190,110,0.14)');
  gr.addColorStop(0.5, 'rgba(255,170,90,0.04)'); gr.addColorStop(1, 'rgba(255,160,80,0)');
  x.fillStyle = gr; x.fillRect(0, 0, S, S);
  x.globalCompositeOperation = 'lighter';
  for (let k = 0; k < 6; k++) {
    const a = k * Math.PI / 3 + 0.2, l = k % 2 ? 0.55 : 0.9;
    const sg = x.createLinearGradient(h, h, h + Math.cos(a) * h * l, h + Math.sin(a) * h * l);
    sg.addColorStop(0, 'rgba(255,240,210,0.5)'); sg.addColorStop(1, 'rgba(255,220,170,0)');
    x.strokeStyle = sg; x.lineWidth = 1.2;
    x.beginPath(); x.moveTo(h, h); x.lineTo(h + Math.cos(a) * h * l, h + Math.sin(a) * h * l); x.stroke();
  }
  return c;
}

export const VARIATIONS = VARS.length;

/** Dessin de la trajectoire n° i (1 à 20), pour la bibliothèque : points [x, y] entre 0 et 1. */
export function pathPreview(i, n = 90) {
  const v = VARS[(i - 1) % VARIATIONS], P = [];
  for (let j = 0; j <= n; j++) {
    let p = v.F(0.06 + 0.94 * j / n);
    if (v.tilt) p = [p[0], p[1] * Math.cos(v.tilt) - p[2] * Math.sin(v.tilt), p[1] * Math.sin(v.tilt) + p[2] * Math.cos(v.tilt)];
    P.push(p);
  }
  // Vue de trois quarts : les deux axes les plus étendus, le troisième en fuite.
  const ext = [0, 1, 2].map((a) => Math.max(...P.map((p) => p[a])) - Math.min(...P.map((p) => p[a])));
  const ord = [0, 1, 2].sort((a, b) => ext[b] - ext[a]);
  const Q = P.map((p) => [p[ord[0]] + p[ord[2]] * 0.45, p[ord[1]] + p[ord[2]] * 0.3]);
  const x0 = Math.min(...Q.map((q) => q[0])), x1 = Math.max(...Q.map((q) => q[0])), y0 = Math.min(...Q.map((q) => q[1])), y1 = Math.max(...Q.map((q) => q[1]));
  const sc = Math.max(x1 - x0, y1 - y0) || 1;
  return Q.map((q) => [0.5 + (q[0] - (x0 + x1) / 2) / sc, 0.5 - (q[1] - (y0 + y1) / 2) / sc]);
}

/**
 * Crée le moteur. `tex` : adresses des textures (day, night, spec, clouds, moon).
 */
export function createVol(tex) {
  let GL = null, glFailed = false;
  try { GL = createVerseGL(tex); } catch (e) { console.warn('WebGL indisponible : rendu à plat', e); GL = null; glFailed = true; }
  const SUN = sunSprite(256);
  let S = null;            // scène de la page courante
  let GRAIN = null, grainPat = null;
  let queue = Promise.resolve();

  function buildPath(v, TOTAL) {
    const M = 2400, pts = [];
    for (let i = 0; i <= M; i++) {
      let p = v.F(i / M);
      if (v.tilt) p = [p[0], p[1] * Math.cos(v.tilt) - p[2] * Math.sin(v.tilt), p[1] * Math.sin(v.tilt) + p[2] * Math.cos(v.tilt)];
      pts.push(p);
    }
    const measure = (P) => { let L = 0; const cum = [0]; for (let i = 1; i < P.length; i++) { L += len(sub(P[i], P[i - 1])); cum.push(L); } return { L, cum }; };
    let P = pts, m = measure(P), k = TOTAL / m.L;
    // Une page entière étire beaucoup la courbe : le cœur d'une spirale devient
    // alors un tout petit cercle où les mots s'enroulent et deviennent
    // illisibles. On retire les deux bouts tant que le virage est plus serré
    // que RMIN (en largeurs de mot), puis on remet la courbe à la longueur.
    const RMIN = 4.5;
    const radius = (i, step) => {
      const a = P[Math.max(0, i - step)], b = P[i], c = P[Math.min(P.length - 1, i + step)];
      const t1 = norm(sub(b, a)), t2 = norm(sub(c, b)), d = (len(sub(b, a)) + len(sub(c, b))) / 2 * k;
      const bend = len(sub(t2, t1));
      return bend < 1e-6 ? Infinity : d / bend;
    };
    const step = 6, win = 60;
    const calm = (i) => { for (let j = i; j <= Math.min(P.length - 1, i + win); j += step) if (radius(j, step) < RMIN) return false; return true; };
    const calmBack = (i) => { for (let j = i; j >= Math.max(0, i - win); j -= step) if (radius(j, step) < RMIN) return false; return true; };
    let i0 = 0, i1 = P.length - 1;
    while (i0 < P.length * 0.45 && !calm(i0)) i0 += step;
    while (i1 > P.length * 0.55 && !calmBack(i1)) i1 -= step;
    if (i0 > 0 || i1 < P.length - 1) { P = P.slice(i0, i1 + 1); m = measure(P); k = TOTAL / m.L; }
    return { pts: P.map((q) => mul(q, k)), cum: m.cum.map((c) => c * k), M: P.length - 1 };
  }
  function at(path, s) {
    const { pts, cum, M } = path;
    s = Math.max(0, Math.min(cum[M] - 1e-6, s));
    let lo = 0, hi = M;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const k = (s - cum[lo]) / ((cum[hi] - cum[lo]) || 1);
    return lerp3(pts[lo], pts[hi], k);
  }
  const tangent = (path, s) => norm(sub(at(path, s + 0.08), at(path, s - 0.08)));
  function frame(v, path, s) {
    const T = tangent(path, s);
    const P = at(path, s);
    let U;
    switch (v.up) {
      case 'flat': U = cross(T, Y); break;
      case 'flatXY': U = cross(T, Z); break;
      case 'radialY': U = [P[0], 0, P[2]]; break;
      case 'radialZ': U = [P[0], P[1], 0]; break;
      case 'axisZ': U = Z; break;
      case 'bank': { const n = sub(tangent(path, s + 0.6), tangent(path, s - 0.6)); U = add(Y, mul(n, -v.bank)); break; }
      case 'roll': U = rotAround([0, 1, 0], T, s * v.roll); break;
      case 'twist': U = rotAround([0, 1, 0], T, Math.sin(s * GA * 0.25) * 0.9); break;
      default: U = Y;
    }
    U = sub(U, mul(T, dot(U, T)));
    if (len(U) < 1e-4) U = cross(T, [1, 0, 0]);
    U = norm(U);
    const B = norm(cross(mul(T, -1), U));
    return { P, T, U, B };
  }

  /**
   * Nouvelle page. words : [{ t: glyphes QPC du mot, wi: rang du mot dans le
   * suivi de la voix }], dans l'ordre de lecture. family : nom de la police
   * déjà chargée dans la page (rendu à plat, et mesure). variant : 1 à 20.
   */
  async function setPage({ fontUrl, family, words, variant, seed, monde, alea }) {
    let vi = (((variant || 1) - 1) % VARIATIONS + VARIATIONS) % VARIATIONS;
    const paysage = monde && monde !== 'univers' && MONDES[monde] ? monde : null;
    // Un paysage a un sol : seules les trajectoires « couloir » y volent.
    if (paysage && !VARS[vi].couloir) vi = COULOIRS[(seed || 0) % COULOIRS.length] - 1;
    let v = VARS[vi];
    const mc = document.createElement('canvas').getContext('2d');
    mc.font = `100px ${family}`;
    let s = LEAD;
    const W0 = words.map((w, i) => {
      const width = Math.max(0.2, mc.measureText(w.t).width / 100);
      const o = { t: w.t, wi: w.wi, w: width, s0: s, c: s + width / 2, mark: i > 0 && words[i - 1].wi === w.wi };
      s += width + GAP;
      return o;
    });
    const TOTAL = s + TAIL;
    // Sans numéro de trajectoire : celle du hasard, propre à ce tirage.
    if (!variant) { v = hasard(alea == null ? seed || 1 : alea, TOTAL, false); vi = 30 + ((alea || 0) % 97); }
    const path = buildPath(v, TOTAL);
    const r = rng((seed || 1) * 101 + vi * 7 + 7);
    // Poussière proche, le long du fil : elle donne le vol par parallaxe.
    const dust = [];
    const nd = Math.min(420, Math.round(TOTAL * 1.6));
    for (let j = 0; j < nd; j++) {
      const s0 = r() * TOTAL, P = at(path, s0);
      const dir = norm([r() - 0.5, r() - 0.5, r() - 0.5]);
      dust.push({ s0, p: add(P, mul(dir, 2 + r() * 8)), b: Math.pow(r(), 2.2), spr: r() < 0.7 ? 1 : 0, ph: r() * TAU, fq: 0.5 + r() * 1.2 });
    }
    dust.sort((a, b) => a.s0 - b.s0);
    // Ciel : des étoiles à l'infini. Beaucoup de faibles, très peu de brillantes.
    const sky = [];
    for (let j = 0; j < 520; j++) {
      const zz = r() * 2 - 1, an = r() * TAU, rr = Math.sqrt(1 - zz * zz);
      const b = Math.pow(r(), 4.2), c = r();
      sky.push({ d: [rr * Math.cos(an), zz, rr * Math.sin(an)], b, spr: c < 0.12 ? 0 : c < 0.62 ? 2 : c < 0.88 ? 3 : 1, ph: r() * TAU, fq: 1.3 + r() * 3.1, fq2: 0.4 + r() * 0.9 });
    }
    // Terre, Lune et Soleil : placés là où regardera la caméra à certains
    // moments de la page, pour qu'ils apparaissent au fil du vol, pas en permanence.
    const look = (u) => {
      const s0 = LEAD + (TOTAL - LEAD - TAIL) * u, fr = frame(v, path, s0);
      const C = add(add(add(fr.P, mul(fr.T, v.o[0])), mul(fr.U, v.o[1])), mul(fr.B, v.o[2]));
      const F = norm(sub(at(path, s0 + v.ahead), C));
      let U = norm(lerp3(fr.U, Y, v.worldUp == null ? 0.25 : v.worldUp));
      U = norm(sub(U, mul(F, dot(U, F))));
      return { F, U, R: norm(cross(F, U)) };
    };
    const bodies = [];
    const which = [['earth', 'moon', 'sun'], ['earth', 'sun'], ['moon', 'sun', 'earth'], ['earth', 'moon']][(seed || 0) % 4];
    which.forEach((kind, n) => {
      const L = look(0.18 + 0.3 * n + r() * 0.08);
      const side = r() < 0.5 ? -1 : 1;
      if (kind === 'earth') bodies.push({ kind, d: norm(add(mul(L.F, 0.42), add(mul(L.U, -0.9), mul(L.R, (r() - 0.5) * 0.4)))), ang: 0.44 });
      if (kind === 'moon') bodies.push({ kind, d: norm(add(mul(L.F, 0.9), add(mul(L.U, 0.3 + r() * 0.12), mul(L.R, side * (0.22 + r() * 0.12))))), ang: 0.03 });
      if (kind === 'sun') bodies.push({ kind, d: norm(add(mul(L.F, 0.85), add(mul(L.U, 0.42), mul(L.R, side * (0.4 + r() * 0.2))))), ang: 0.012 });
    });
    const sunB = bodies.find((b) => b.kind === 'sun');
    const L0 = look(0.5);
    const sunDir = sunB ? sunB.d : norm(add(add(mul(L0.F, -0.25), mul(L0.U, 0.45)), mul(L0.R, 0.85)));
    // Du rang dans le suivi de la voix au mot de la trajectoire.
    const byWi = new Map();
    W0.forEach((w, i) => { if (!byWi.has(w.wi)) byWi.set(w.wi, i); });
    const land = paysage ? { key: paysage, M: MONDES[paysage], T: terrain(paysage, path.pts) } : null;
    if (GL) { GL.setLook(land && land.M.mots, land && land.M.lum); if (land) GL.monde.set(paysage, path.pts, seed || 0); }
    const next = { land, zoom: 1, v, vi, path, words: W0, TOTAL, dust, sky, bodies, sunDir, byWi, cam: null, off: [0, 0], sm: null, lv: 0, last: 0, ready: !GL };
    S = next;
    if (GL) {
      // Une page à la fois : si on change de page pendant un chargement, les
      // volumes de l'ancienne ne doivent jamais se glisser dans la nouvelle.
      const job = queue.then(async () => {
        if (S !== next || !GL) return;
        try {
          await GL.setWords(fontUrl, W0.map((w) => ({ t: w.t })));
          if (S !== next) return;
          for (let i = 0; i < Math.min(W0.length, 10); i++) GL.build(i);
        } catch (e) { console.warn('Volumes indisponibles : rendu à plat', e); GL = null; glFailed = true; }
      });
      queue = job.catch(() => {});
      await job;
      if (S !== next) return;
    }
    next.ready = true;
  }

  /** Position de lecture sur le fil, à partir du curseur (en mots du suivi). */
  function reading(cursor) {
    const W0 = S.words, N = W0.length;
    let k = Math.floor(cursor), i = S.byWi.get(k);
    // Mot du suivi absent de la trajectoire (basmala…) : le mot suivant présent.
    if (i == null) { i = W0.findIndex((w) => w.wi >= k); if (i < 0) return { i: N - 1, s: W0[N - 1].s0 + W0[N - 1].w, f: 1 }; return { i, s: W0[i].s0, f: 0 }; }
    const f = Math.max(0, Math.min(1, cursor - k));
    return { i, s: W0[i].s0 + f * W0[i].w, f };
  }

  /**
   * Dessine l'image : g contexte 2D de W×H. st : { cursor, level, now, line }.
   */
  function draw(g, W, H, st) {
    if (!S) return false;
    const v = S.v, path = S.path, W0 = S.words, N = W0.length;
    const now = st.now, t = now / 1000;
    const dt = S.last ? Math.min(0.1, (now - S.last) / 1000) : 0.016; S.last = now;
    const cursor = Math.max(0, st.cursor || 0);
    const rd = reading(cursor);
    const sRead = rd.s;
    // Un grand saut (retour au début, verset repris loin) : on coupe, avec un
    // fondu, au lieu de traverser la page à toute vitesse.
    if (S.sm != null && Math.abs(sRead - S.sm) > CUT) { S.sm = null; S.cam = null; S.cut = now; }
    if (S.cut === -1) S.cut = now;
    const smPrev = S.sm;
    S.sm = S.sm == null ? sRead : S.sm + (sRead - S.sm) * Math.min(1, dt * 3);
    S.lv += ((st.level || 0) - S.lv) * Math.min(1, dt * 10);
    const sc = S.sm;
    const speed = smPrev == null ? 0 : Math.abs(sc - smPrev) / Math.max(dt, 1e-3);
    // Mot sous la caméra (c'est le mot lu, à un souffle près : la caméra glisse).
    let si = Math.max(0, Math.min(N - 1, S.si || 0));
    while (si < N - 1 && W0[si + 1].s0 <= sc) si++;
    while (si > 0 && W0[si].s0 > sc) si--;
    S.si = si;

    /* La caméra est attachée au fil, pas au monde : son repère est la moyenne
       des repères du fil autour du point de lecture. Elle tourne donc en
       douceur avant et après chaque virage, et ne peut jamais se retrouver
       derrière les lettres ni les traverser, même si la voix saute des mots.
       Le lissage dans le temps qui reste se raidit avec la vitesse : la caméra
       n'a jamais plus d'une demi-largeur de mot de retard sur sa place. */
    const fr = frame(v, path, sc);
    let Tm = [0, 0, 0], Um = [0, 0, 0], Pm = [0, 0, 0], Lm = [0, 0, 0];
    for (const [d, wt] of RIG) {
      const f2 = frame(v, path, sc + d);
      Tm = add(Tm, mul(f2.T, wt)); Um = add(Um, mul(f2.U, wt)); Pm = add(Pm, mul(f2.P, wt));
      Lm = add(Lm, mul(at(path, sc + d + v.ahead), wt));
    }
    Tm = norm(Tm); Um = sub(Um, mul(Tm, dot(Um, Tm)));
    Um = len(Um) < 1e-3 ? fr.U : norm(Um);
    const Bm = norm(cross(mul(Tm, -1), Um));
    let o = v.o.map((x) => x * S.zoom);
    if (v.breatheCam) { const k = 1 + 0.25 * (0.5 + 0.5 * Math.sin(t * TAU / 13)); o = o.map((x) => x * k); }
    let off = add(add(mul(Tm, o[0]), mul(Um, o[1])), mul(Bm, o[2] * (1 - S.lv * 0.06)));
    if (v.orbit) off = rotAround(off, Um, Math.min(0.3, v.orbit[0]) * Math.sin(t * TAU * v.orbit[1]));
    const C = add(Pm, off);
    const Lk = add(Lm, mul(Um, v.lift || 0.15));
    const wu = v.worldUp == null ? 0.25 : v.worldUp;
    const Up = norm(lerp3(Um, Y, wu));
    if (!S.cam) S.cam = { C, L: Lk, Up };
    const kc = 1 - Math.exp(-dt * (2.4 + speed * 2));
    S.cam.C = lerp3(S.cam.C, C, kc); S.cam.L = lerp3(S.cam.L, Lk, Math.min(1, kc * 1.3)); S.cam.Up = norm(lerp3(S.cam.Up, Up, kc));
    const land = S.land;
    let clearance = 99;
    if (land) {
      // La caméra ne descend jamais à moins de 1,2 du sol ou de l'eau.
      const gy = land.T.ground(S.cam.C[0], S.cam.C[2]);
      if (S.cam.C[1] < gy + 1.2) S.cam.C = [S.cam.C[0], gy + 1.2, S.cam.C[2]];
      clearance = C[1] - gy;
    }
    const fwd = norm(sub(S.cam.L, S.cam.C));
    const right = norm(cross(fwd, S.cam.Up));
    const up = cross(right, fwd);
    // Cadre de la vidéo (9:16) dans l'image : tout le cadrage se règle sur lui,
    // l'image peut être plus large (affichage plein écran).
    const sf = st.safe || { x: 0, y: 0, w: W, h: H };
    const SX = sf.x, SY = sf.y, SW = sf.w, SH = sf.h;
    const f = SH * 0.95;
    const Cc = S.cam.C;
    const proj = (p) => { const d = sub(p, Cc); const z = dot(d, fwd); return [W / 2 + f * dot(d, right) / z, H / 2 - f * dot(d, up) / z, z]; };

    // Cadrage : le mot lu se pose sur la ligne d'or basse du cadre (1/φ de la
    // hauteur), et les mots autour de la voix (celui d'avant, les deux qui arrivent
    // devant) tiennent entiers dans l'image : on recentre, et si le
    // groupe est trop large, la caméra recule doucement.
    const pr = proj(at(path, sc));
    if (pr[2] > 0.1) {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      const ciK = si;
      for (let i = Math.max(0, ciK - 1); i <= Math.min(N - 1, ciK + (v.alea ? 1 : 2)); i++) {
        const w = W0[i];
        if (w.wi > cursor + AHEAD - 1.5) continue;    // pas encore apparu
        const F2 = frame(v, path, w.c);
        for (const e of [-0.6, 0.6]) for (const h of [-0.45, 0.45]) {
          const q = proj(add(add(F2.P, mul(F2.T, e * w.w)), mul(F2.U, h)));
          if (q[2] < 0.3) continue;
          x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]);
        }
      }
      const want = [SX + SW / 2 - pr[0], SY + SH / PHI - pr[1]];
      const M = SW * 0.07;   // marge de sécurité sur les côtés
      if (x1 > x0) {
        const span = x1 - x0;
        // Recentre juste assez pour que le groupe rentre entre les marges.
        if (span < SW - 2 * M) want[0] = Math.max(SX + M - x0, Math.min(SX + SW - M - x1, want[0]));
        else want[0] = SX + SW / 2 - (x0 + x1) / 2;
        want[1] = Math.max(SY + SH * 0.14 - y0, Math.min(SY + SH * 0.8 - y1, want[1]));
        const fill = Math.max(span / (SW - 2 * M), (y1 - y0) / (SH * 0.62));
        // Le groupe occupe ~80 % de la largeur utile : ni coupé, ni minuscule.
        const goal = Math.max(0.8, Math.min(v.alea ? 2.8 : 1.8, S.zoom * Math.max(0.85, Math.min(1.25, fill / 0.8))));
        S.zoom += (goal - S.zoom) * Math.min(1, dt * 1.6);
      }
      S.off[0] += (want[0] - S.off[0]) * Math.min(1, dt * 2.6);
      S.off[1] += (want[1] - S.off[1]) * Math.min(1, dt * 2.6);
    }
    const ox = S.off[0], oy = S.off[1];
    {
      // Mesures du cadrage du mot lu (banc d'essai des trajectoires).
      const w = W0[si], F2 = frame(v, path, w.c);
      const a = proj(add(F2.P, mul(F2.T, -w.w / 2))), b = proj(add(F2.P, mul(F2.T, w.w / 2))), c = proj(F2.P), d = proj(add(F2.P, mul(F2.U, 0.3)));
      const wpx = Math.hypot(b[0] - a[0], b[1] - a[1]);
      S.stat = {
        width: wpx / SW,                                         // largeur du mot / largeur de la vidéo
        along: wpx ? (a[0] - b[0]) / wpx : 0,                    // 1 = se lit bien de droite à gauche
        upright: (c[1] - d[1]) / (Math.hypot(d[0] - c[0], d[1] - c[1]) || 1),   // 1 = bien droit
        facing: dot(F2.B, norm(sub(Cc, F2.P))),                  // 1 = de face
        inside: Math.min(a[0] + ox - SX, SX + SW - (a[0] + ox), b[0] + ox - SX, SX + SW - (b[0] + ox)) / SW,
        depth: c[2], em: wpx / SW / w.w, clearance,
      };
    }

    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (!S.bg || S.bgH !== H * 1e5 + W) {
      S.bg = g.createRadialGradient(W / 2, SY + SH / PHI, 10, W / 2, SY + SH / PHI, Math.max(W, H) * 0.95);
      S.bg.addColorStop(0, '#060A16'); S.bg.addColorStop(0.6, '#03050C'); S.bg.addColorStop(1, '#010207');
      S.bgH = H * 1e5 + W;
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    const fovY = 2 * Math.atan(H / 2 / f) * 180 / Math.PI;
    const u = SH / 960;
    if (land) {
      // Fond noir d'abord : les bords adoucis des arbres ne laissent pas transparaître l'image d'avant.
      if (GL) { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.drawImage(GL.monde.render({ W, H, cam: S.cam, fovY, t, shift: [ox, oy] }), 0, 0); }
      else {
        const c = land.M.ciel, rgb = (q) => `rgb(${q.map((x) => Math.round(x * 255)).join(',')})`;
        const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, rgb(c.zen)); gr.addColorStop(0.6, rgb(c.hor)); gr.addColorStop(1, rgb(c.bas));
        g.fillStyle = gr; g.fillRect(0, 0, W, H);
      }
    } else {
    g.fillStyle = S.bg; g.fillRect(0, 0, W, H);

    // Le ciel, à l'infini : il tourne avec la caméra, sans se rapprocher.
    g.globalCompositeOperation = 'lighter';
    for (const s2 of S.sky) {
      const z = dot(s2.d, fwd);
      if (z < 0.05) continue;
      const x = W / 2 + f * dot(s2.d, right) / z + ox * 0.15, y = H / 2 - f * dot(s2.d, up) / z + oy * 0.15;
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      const tw = 1 + (0.32 - s2.b * 0.2) * Math.sin(t * s2.fq + s2.ph) * Math.sin(t * s2.fq2 + s2.ph * 1.7);
      const size = (3.2 + s2.b * 15) * u;
      g.globalAlpha = Math.min(1, (0.16 + s2.b * 0.9) * tw);
      g.drawImage(s2.b > 0.55 ? SPIKE[s2.spr] : SPR[s2.spr], x - size / 2, y - size / 2, size, size);
    }
    // Terre, Lune, Soleil : à l'infini, visibles seulement quand la caméra se tourne vers eux.
    const glBodies = [];
    for (const b of S.bodies) {
      const z = dot(b.d, fwd);
      if (b.kind !== 'sun') { if (GL && z > -0.7) glBodies.push(b); continue; }
      if (z < 0.08) continue;
      const cx = W / 2 + f * dot(b.d, right) / z + ox * 0.1, cy = H / 2 - f * dot(b.d, up) / z + oy * 0.1;
      const size = f * 0.55;
      g.globalAlpha = 0.9;
      g.drawImage(SUN, cx - size / 2, cy - size / 2, size, size);
    }
    g.globalCompositeOperation = 'source-over';
    if (GL && glBodies.length) {
      g.globalAlpha = 1;
      g.drawImage(GL.renderBodies({ W, H, cam: S.cam, fovY, sun: S.sunDir, t, list: glBodies }), ox * 0.1, oy * 0.1);
    }
    }

    // Poussière proche, chaude, très retenue : seulement autour de la voix.
    g.globalCompositeOperation = 'lighter';
    for (const d of S.dust) {
      if (d.s0 < sc - 30) continue;
      if (d.s0 > sc + 40) break;
      const p = proj(d.p);
      if (p[2] < 0.5) continue;
      const x = p[0] + ox, y = p[1] + oy;
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      const size = Math.min(16 * u, Math.max(3 * u, f * 0.05 / p[2])) * (0.8 + d.b);
      const tw = 0.85 + 0.15 * Math.sin(t * d.fq + d.ph);
      g.globalAlpha = (0.12 + d.b * 0.45) * Math.min(1, 7 / p[2]) * tw * (0.8 + S.lv * 0.35) * (land && land.M.flocons ? 1.8 : 1);
      g.drawImage(land ? SPR[2] : d.spr ? GOLD_SPR : SPR[2], x - size / 2, y - size / 2, size, size);
    }
    g.globalCompositeOperation = 'source-over';

    const breathe = (P, s2) => (v.breathe ? add(P, mul(norm([P[0], 0, P[2]]), S.lv * 0.7 * Math.sin(s2 * 0.9 - t * 3))) : P);
    // Le fil : un filament de lumière, or derrière la voix, blanc bleuté devant.
    if (st.line !== false) {
      const pts = [];
      for (let s2 = Math.max(0, sc - 16); s2 < Math.min(S.TOTAL, sc + 24); s2 += 0.18) {
        const p = proj(add(breathe(at(path, s2), s2), mul(frame(v, path, s2).U, -0.62)));
        pts.push([p[0] + ox, p[1] + oy, p[2], s2]);
      }
      g.globalCompositeOperation = land ? 'source-over' : 'lighter'; g.lineCap = 'butt'; g.lineJoin = 'round';
      const filA = land ? land.M.fil[0] : '#BFD3FF', filB = land ? land.M.fil[1] : '#F2C77A';
      for (const [wk, ak] of land ? [[0.03, 0.16], [0.011, 0.8]] : [[0.11, 0.035], [0.035, 0.1], [0.009, 0.55]]) {
        for (let i = 1; i < pts.length; i++) {
          const p = pts[i], q = pts[i - 1];
          if (p[2] < 0.25 || q[2] < 0.25) continue;
          const ahead = p[3] > sc;
          const fadeEnds = ahead ? Math.pow(1 - (p[3] - sc) / 24, 1.6) : Math.pow(1 - (sc - p[3]) / 16, 1.2);
          g.globalAlpha = ak * fadeEnds * (0.75 + S.lv * 0.5);
          g.strokeStyle = ahead ? filA : filB;
          g.lineWidth = Math.max(0.5, f * wk / p[2]);
          g.beginPath(); g.moveTo(q[0], q[1]); g.lineTo(p[0], p[1]); g.stroke();
        }
      }
      const sp = sc + ((t * 2.6) % 9), pp = proj(add(breathe(at(path, sp), sp), mul(frame(v, path, sp).U, -0.62)));
      if (pp[2] > 0.3) { const sz = Math.min(40 * u, f * 0.12 / pp[2]); g.globalAlpha = 0.35 * (1 - ((t * 2.6) % 9) / 9); g.drawImage(SPR[2], pp[0] + ox - sz / 2, pp[1] + oy - sz / 2, sz, sz); }
      g.globalCompositeOperation = 'source-over';
    }

    // Les mots : ceux qui sont autour de la voix, déjà là quelques mots en avance.
    const ci = rd.i;
    const list = [];
    const i0 = Math.max(0, ci - 70), i1 = Math.min(N - 1, ci + AHEAD + 4);
    for (let i = i0; i <= i1; i++) {
      const w = W0[i];
      const reveal = smooth((cursor + AHEAD - w.wi) / 2.2);
      if (reveal <= 0.001) continue;
      const F2 = frame(v, path, w.c);
      const O = add(breathe(F2.P, w.c), mul(F2.U, (1 - reveal) * 0.8));
      const p0 = proj(O);
      if (p0[2] < 0.35) continue;
      const d = w.mark ? (cursor >= w.wi + 1 ? 1 : 0) : Math.max(0, Math.min(1, cursor - w.wi));
      // Jamais de mot coupé par le bord : un mot qui touche le bord de l'image s'efface.
      let edge = 1;
      for (const e of [-0.55, 0.55]) {
        const q = proj(add(O, mul(F2.T, e * w.w)));
        // Bords : ceux de la vidéo pendant l'enregistrement, ceux de l'écran sinon.
        const bx = st.recording ? SX : 0, bw = st.recording ? SW : W;
        const x = q[0] + ox, y = q[1] + oy, m = bw * 0.03;
        const inside = Math.min(x - bx - m, bx + bw - m - x, y - SY - SH * 0.1, SY + SH * 0.86 - y);
        edge = Math.min(edge, q[2] < 0.35 ? 0 : smooth(inside / (SW * 0.06)));
      }
      if (v.alea ? (i >= ci - 1 && i <= ci + 1) || i === si : (i >= ci && i <= ci + 2) || (i >= si && i <= si + 1)) edge = Math.max(edge, 0.85);   // le mot lu et les suivants ne s'éteignent jamais
      if (edge <= 0.001) continue;
      list.push({ i, z: p0[2], O, F2, reveal, d, edge });
    }
    if (GL) {
      // Volumes à fabriquer : d'abord le plus proche de la voix, deux par image.
      let made = 0;
      for (let i = ci; i <= Math.min(N - 1, ci + AHEAD + 10) && made < 1; i++) if (!GL.built(i)) { GL.build(i); made++; }
      for (let i = ci - 1; i >= Math.max(0, ci - 70) && made < 1; i--) if (!GL.built(i)) { GL.build(i); made++; }
      // Puis toute la suite de la page, d'avance : aucun mot n'apparaît d'un coup parce que son volume arrive en retard.
      for (let i = ci + AHEAD + 11; i <= Math.min(N - 1, ci + 80) && made < 1; i++) if (!GL.built(i)) { GL.build(i); made++; }
      for (let i = 0; i < ci - BEHIND; i++) GL.drop(i);
      const ws = new Array(N), cutNow = S.cut != null && now - S.cut < 80;
      for (const it of list) {
        const w = W0[it.i], F2 = it.F2;
        const but = it.edge * (it.d >= 1 ? Math.max(0.7, 1 - Math.max(0, sc - w.c - 30) / 60) : it.d > 0 ? 1 : Math.min(1, it.reveal * 1.1));
        // L'opacité de chaque mot glisse vers sa valeur : jamais de mot qui clignote
        // ou surgit, même si son volume vient d'être fabriqué ou s'il frôle le bord.
        if (!GL.built(it.i)) { w.al = 0; continue; }
        w.al = w.al == null || w.alT !== S ? (cutNow ? but : 0) : w.al + (but - w.al) * (1 - Math.exp(-dt / 0.2));
        w.alT = S;
        if (w.al < 0.004) continue;
        ws[it.i] = { O: it.O, T: F2.T, U: F2.U, B: F2.B, reveal: it.reveal, d: it.d, alpha: w.al, visible: true };
      }
      const focus = add(at(path, sRead), mul(fr.B, 0.9));
      g.globalAlpha = 1;
      if (land) {
        // Lumière de face pour lire, contre-jour du soleil du paysage, et même décalage d'optique : les lettres ne glissent pas sur le décor.
        const sun = land.M.ciel.sun, Lg = norm(add(add(mul(up, 0.7), mul(right, -0.5)), mul(fwd, -0.6)));
        g.drawImage(GL.render({ W, H, cam: S.cam, fovY, light: Lg, rim: [sun[0], sun[1] + 0.25, sun[2]], lv: S.lv * 0.5, t, focus, words: ws, shift: [ox, oy] }), 0, 0);
      } else {
        const Lg = norm(add(add(mul(up, 0.75), mul(right, -0.45)), mul(fwd, -0.55)));
        g.drawImage(GL.render({ W, H, cam: S.cam, fovY, light: Lg, lv: S.lv, t, focus, words: ws }), ox, oy);
      }
    } else {
      // Sans WebGL : les mots à plat, en perspective, ivoire puis or.
      list.sort((a, b) => b.z - a.z);
      g.font = `100px ${st.family}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (const it of list) {
        const w = W0[it.i], F2 = it.F2;
        const p0 = proj(it.O), pX = proj(add(it.O, mul(F2.T, -0.01))), pY = proj(add(it.O, mul(F2.U, -0.01)));
        const m = [pX[0] - p0[0], pX[1] - p0[1], pY[0] - p0[0], pY[1] - p0[1], p0[0] + ox, p0[1] + oy];
        if (Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])) > 6) continue;
        g.setTransform(...m);
        g.globalAlpha = it.edge * (it.d >= 1 ? Math.max(0.35, 1 - (sc - w.c) / 18) : it.d > 0 ? 1 : it.reveal);
        g.fillStyle = it.d >= 1 ? '#D9A64E' : '#E6DCC8';
        g.fillText(w.t, 0, 0);
        if (it.d > 0 && it.d < 1) {
          g.save(); g.beginPath(); g.rect(w.w * 50 - it.d * w.w * 100, -120, w.w * 100, 240); g.clip();
          g.fillStyle = '#FFE3A3'; g.fillText(w.t, 0, 0); g.restore();
        }
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
    }

    // Optique : vignettage doux et grain très fin.
    if (!S.vig || S.vigH !== H * 1e5 + W) {
      const R = Math.hypot(W, H) / 2;
      S.vig = g.createRadialGradient(W / 2, H * 0.52, R * 0.5, W / 2, H * 0.52, R * 1.05);
      S.vig.addColorStop(0, 'rgba(0,0,0,0)'); S.vig.addColorStop(1, 'rgba(0,0,0,0.55)');
      S.vigH = H * 1e5 + W;
    }
    g.globalAlpha = land ? 0.3 : 1; g.fillStyle = S.vig; g.fillRect(0, 0, W, H);
    if (S.cut != null) {
      const a = 1 - (now - S.cut) / 420;
      if (a > 0) { g.globalAlpha = a * a; g.fillStyle = '#02040A'; g.fillRect(0, 0, W, H); } else S.cut = null;
    }
    if (!GRAIN) {
      GRAIN = document.createElement('canvas'); GRAIN.width = GRAIN.height = 256;
      const gx = GRAIN.getContext('2d'), im = gx.createImageData(256, 256), r = rng(5);
      for (let i = 0; i < im.data.length; i += 4) { const v2 = 128 + (r() - 0.5) * 90; im.data[i] = im.data[i + 1] = im.data[i + 2] = v2; im.data[i + 3] = 255; }
      gx.putImageData(im, 0, 0);
      grainPat = g.createPattern(GRAIN, 'repeat');
    }
    g.globalCompositeOperation = 'soft-light'; g.globalAlpha = 0.18;
    const gox = (Math.floor(t * 24) * 97) % 256, goy = (Math.floor(t * 24) * 61) % 256;
    g.fillStyle = grainPat; g.translate(-gox, -goy); g.fillRect(gox, goy, W, H);
    g.restore();
    return true;
  }

  /** Repart du début (au lancement de l'enregistrement). */
  function reset() { if (S) { S.cam = null; S.sm = null; S.off = [0, 0]; S.last = 0; S.zoom = 1; S.cut = -1; } }

  return {
    setPage, draw, reset,
    get ready() { return Boolean(S && S.ready); },
    get gl() { return Boolean(GL) && !glFailed; },
    get stat() { return S && S.stat; },
  };
}
