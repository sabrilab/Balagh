/* Les « mondes » du vol : le décor dans lequel volent les mots.

   Univers est le monde d'origine (étoiles, Terre, Lune : dessiné par vol.mjs
   et vol-gl.mjs). Les autres mondes sont des paysages : un ciel, un relief ou
   une mer, une brume, et une matière de lettres accordée. Leur relief est
   calculé ici, sans WebGL, pour que le banc d'essai puisse vérifier que la
   caméra ne touche jamais le sol ; vol-gl.mjs en fait le maillage.

   Unité : 1 = la hauteur d'un em du texte (un mot fait à peu près 1 de large).
   Les paysages ne s'emploient qu'avec les trajectoires « couloir », qui
   avancent vers -z à altitude constante : le relief suit le fil. */

const hash = (ix, iz) => { let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const sm = (t) => t * t * (3 - 2 * t);
const st = (a, b, x) => sm(Math.max(0, Math.min(1, (x - a) / (b - a))));
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = sm(x - ix), fz = sm(z - iz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}
function fbm(x, z, o = 4) { let s = 0, a = 0.5, n = 0; for (let i = 0; i < o; i++) { s += a * vnoise(x, z); n += a; x = x * 2.03 + 17.1; z = z * 2.03 - 9.7; a *= 0.5; } return s / n; }
const billow = (x, z, o = 3) => { let s = 0, a = 0.5, n = 0; for (let i = 0; i < o; i++) { s += a * (1 - Math.abs(2 * vnoise(x, z) - 1)); n += a; x = x * 2.1 + 5.3; z = z * 2.1 + 1.7; a *= 0.5; } return s / n; };

/* Relief de chaque paysage : hauteur au-dessus du « sol de référence » (qui
   passe `clear` sous le fil), en fonction de la position et de la distance
   au fil `a`. Près du fil, le relief reste bas : c'est le couloir de vol. */
const RELIEF = {
  dunes(x, z, a) {
    const wx = x + 22 * vnoise(x / 95, z / 95), wz = z + 22 * vnoise(x / 95 + 40, z / 95);
    const prof = (u) => { const p = u - Math.floor(u); return p < 0.66 ? sm(p / 0.66) : sm((1 - p) / 0.34); };   // pente douce au vent, face raide sous le vent
    const big = prof((wx * 0.86 + wz * 0.3) / 64 + 1.8 * vnoise(x / 190, z / 190)) * (5 + 10 * vnoise(x / 230 + 9, z / 230));
    const small = prof((wx * 0.5 - wz * 0.7) / 21 + vnoise(x / 60, z / 60)) * 1.5 * (1 - st(60, 150, a));
    const c = st(3.5, 46, a);
    return (big + small) * (0.1 + 0.9 * c) * (1 + a / 260) - 1.6;
  },
  vallee(x, z, a) {
    if (a < 4.2) return -1.4;                                   // lit de la rivière (sous l'eau)
    const bank = -1.4 + 1.9 * st(4.2, 8.5, a) + 2.4 * st(8.5, 48, a);   // berge, puis prairie
    const m = Math.max(0, a - 38);
    const mass = 170 * (1 - Math.exp(-Math.pow(m / 150, 1.4))) * (0.2 + 1.25 * fbm(x / 130, z / 130, 5));
    const ridge = (1 - Math.abs(2 * vnoise(x / 38, z / 38) - 1)) * 7 * st(0, 45, m);
    return bank + 0.5 * fbm(x / 14, z / 14, 2) * st(6, 12, a) + mass + ridge;
  },
  nuages(x, z, a) {
    const c = st(2, 30, a);
    return (8 * billow(x / 48, z / 48) + 2.4 * billow(x / 15, z / 15, 2)) * (0.3 + 0.7 * c) - 5.5;
  },
  foret(x, z, a) {
    const c = st(4, 40, a);
    return 7 * fbm(x / 120, z / 120, 4) * c + Math.pow(Math.max(0, a - 30) / 60, 1.4) * 22 * (0.5 + fbm(x / 90, z / 90, 3)) - 0.6 + 0.3 * vnoise(x / 6, z / 6);
  },
  neige(x, z, a) {
    const m = Math.max(0, a - 48);
    const mass = 95 * (1 - Math.exp(-Math.pow(m / 170, 1.5))) * (0.15 + 1.3 * fbm(x / 150, z / 150, 5));
    const drift = 1.6 * fbm(x / 30, z / 30, 3) * st(3, 16, a) + 2.2 * st(10, 48, a) * vnoise(x / 70, z / 70);
    return mass + drift + (1 - Math.abs(2 * vnoise(x / 44, z / 44) - 1)) * 6 * st(0, 70, m) - 0.8;
  },
};

const hex = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const dir = (x, y, z) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };

/* Chaque monde : ciel, brume, relief, eau, lumière et matière des lettres.
   Le soleil est devant à droite, là où regarde la caméra : il entre dans le
   cadre et borde les lettres d'un liseré. Les lettres gardent leur propre
   lumière de face (comme au cinéma), pour rester lisibles à contre-jour. */
export const MONDES = {
  univers: { nom: 'Univers', sous: 'Étoiles, Terre et Lune' },
  desert: {
    nom: 'Désert', sous: 'Dunes à l’heure dorée',
    relief: 'dunes', clear: 3.1,
    ciel: { zen: hex(0x1f3f86), hor: hex(0xf2a968), bas: hex(0xc98850), sun: dir(0.44, 0.15, -0.88), sunCol: hex(0xffd9a0), glow: 0.5, cirrus: 0.3 },
    brume: [0.0026, 0.02],
    sol: { a: hex(0xc9742f), b: hex(0xf0b468), ombre: hex(0x6a4a80) },
    mots: { color: 0x5a2f1c, sheen: 0xc98a5a, rough: 0.62, fog: 0xe9bd8a },
    lum: { key: 0xffd9a8, keyI: 3.0, rim: 0x9fb6ff, rimI: 0.9, sky: 0xbcc7ea, ground: 0xc58a50, hemiI: 0.9, env: 0.55 },
    fil: ['#FFF3D6', '#B5642F'], grain: [255, 226, 170],
  },
  vallee: {
    nom: 'Rivière et montagnes', sous: 'Une rivière entre les sommets, à l’aube',
    relief: 'vallee', clear: 3.0, arbres: 2, eau: { y: -0.55, deep: hex(0x0f3a44), k: 0.55, v: 0.5 },
    ciel: { zen: hex(0x21457e), hor: hex(0xf2d3b4), bas: hex(0x8fa3ad), sun: dir(0.4, 0.2, -0.9), sunCol: hex(0xffe9c8), glow: 0.7, cirrus: 0.5 },
    brume: [0.0032, 0.035],
    sol: { a: hex(0x58793a), b: hex(0x857d72), ombre: hex(0x3a4a6a), neige: 52 },
    mots: { color: 0xf0e9da, sheen: 0xfff1d6, rough: 0.5, fog: 0xcfd6dc },
    lum: { key: 0xffe6c4, keyI: 2.8, rim: 0x9fc0ff, rimI: 1.0, sky: 0xa9c4ee, ground: 0x2c3a2a, hemiI: 0.8, env: 0.6 },
    fil: ['#FFFFFF', '#F2C77A'], grain: [255, 244, 220],
  },
  ocean: {
    nom: 'Océan', sous: 'Le large, soleil bas sur l’eau',
    relief: null, clear: 3.2, eau: { y: 0, deep: hex(0x06283f), k: 0.2, v: 0.9, houle: 1 },
    ciel: { zen: hex(0x16356e), hor: hex(0xf7b98a), bas: hex(0x0d3a55), sun: dir(0.42, 0.09, -0.9), sunCol: hex(0xffd6a0), glow: 1.0, cirrus: 0.6 },
    brume: [0.0026, 0.0],
    mots: { color: 0xf3ecdf, sheen: 0xffe9cf, rough: 0.42, fog: 0xe7b792 },
    lum: { key: 0xffd2a0, keyI: 2.9, rim: 0x86b4ff, rimI: 1.2, sky: 0x9fb9e6, ground: 0x0e3350, hemiI: 0.85, env: 0.7 },
    fil: ['#FFFFFF', '#FFD08A'], grain: [255, 236, 210],
  },
  ciel: {
    nom: 'Ciel', sous: 'Au-dessus d’une mer de nuages',
    relief: 'nuages', clear: 3.4,
    ciel: { zen: hex(0x2d62c0), hor: hex(0xffe2cc), bas: hex(0xe9d3cf), sun: dir(0.44, 0.2, -0.88), sunCol: hex(0xfff0d8), glow: 0.8, cirrus: 0.35 },
    brume: [0.0048, 0.0],
    sol: { a: hex(0xf7efe9), b: hex(0xffffff), ombre: hex(0x8d9cc6), doux: 1 },
    mots: { color: 0x27448c, sheen: 0xbfd4ff, rough: 0.42, fog: 0xf4dccd },
    lum: { key: 0xfff0d6, keyI: 2.7, rim: 0xa9c6ff, rimI: 1.0, sky: 0xcfe0ff, ground: 0xf0dcd4, hemiI: 1.1, env: 0.7 },
    fil: ['#3E5FA8', '#E0A840'], grain: [255, 255, 255],
  },
  foret: {
    nom: 'Forêt', sous: 'Sapins dans la brume du matin',
    relief: 'foret', clear: 3.0, arbres: 1,
    ciel: { zen: hex(0x5c7f8e), hor: hex(0xe8e2c6), bas: hex(0x9aa893), sun: dir(0.42, 0.24, -0.88), sunCol: hex(0xfff2c8), glow: 1.1, cirrus: 0.0 },
    brume: [0.013, 0.04],
    sol: { a: hex(0x24331f), b: hex(0x4a5a34), ombre: hex(0x1c2a2e) },
    mots: { color: 0xf2ecdc, sheen: 0xfff3d0, rough: 0.5, fog: 0xcdd3bd },
    lum: { key: 0xfff0c6, keyI: 2.6, rim: 0xb6d6c0, rimI: 0.9, sky: 0xc2d2c8, ground: 0x24331f, hemiI: 0.9, env: 0.55 },
    fil: ['#FFFFFF', '#E9C46A'], grain: [240, 255, 210],
  },
  neige: {
    nom: 'Neige', sous: 'Nuit polaire sous l’aurore',
    relief: 'neige', clear: 3.0,
    ciel: { zen: hex(0x03081a), hor: hex(0x15305a), bas: hex(0x0b1830), sun: dir(0.36, 0.3, -0.88), sunCol: hex(0xdfe9ff), glow: 0.3, cirrus: 0.0, etoiles: 1, aurore: 1, lune: 1 },
    brume: [0.0036, 0.03],
    sol: { a: hex(0xb9c9ea), b: hex(0xf4f8ff), ombre: hex(0x1a2c5c), neige: -99, nuit: 1 },
    mots: { color: 0xeaf1fb, sheen: 0xcfe3ff, rough: 0.4, fog: 0x122445 },
    lum: { key: 0xcfe0ff, keyI: 2.3, rim: 0x6dffb9, rimI: 1.3, sky: 0x5a7fc4, ground: 0x27406e, hemiI: 0.8, env: 0.6 },
    fil: ['#D9F7FF', '#F2C77A'], grain: [220, 240, 255], flocons: 1,
  },
};
export const ORDRE = ['univers', 'desert', 'vallee', 'ocean', 'ciel', 'foret', 'neige'];

/**
 * Le terrain d'un paysage le long d'un fil « couloir ».
 * pts : points du fil (z décroissant). Renvoie { y0, ground(x, z), cx(z), z0, z1 } :
 * y0 = sol de référence, ground = altitude du sol (ou de l'eau) en un point.
 */
export function terrain(key, pts) {
  const M = MONDES[key];
  if (!M || key === 'univers') return null;
  const n = pts.length - 1, z0 = pts[0][2], z1 = pts[n][2];
  const cx = (z) => {
    if (z >= z0) return pts[0][0];
    if (z <= z1) return pts[n][0];
    let lo = 0, hi = n;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m][2] >= z) lo = m; else hi = m; }
    const k = (pts[lo][2] - z) / ((pts[lo][2] - pts[hi][2]) || 1);
    return pts[lo][0] + (pts[hi][0] - pts[lo][0]) * k;
  };
  let ymin = Infinity; for (const p of pts) ymin = Math.min(ymin, p[1]);
  const y0 = ymin - M.clear;   // le sol passe sous le point le plus bas du fil
  const rel = M.relief ? RELIEF[M.relief] : null;
  const eau = M.eau ? y0 + M.eau.y : -Infinity;
  const land = (x, z) => (rel ? y0 + rel(x, z, Math.abs(x - cx(z))) : -Infinity);
  return { y0, cx, z0, z1, land, eau, ground: (x, z) => Math.max(land(x, z), eau) };
}
