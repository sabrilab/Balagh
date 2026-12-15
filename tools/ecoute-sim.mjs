// Récitation simulée pour éprouver le suivi par l'écoute : node tools/ecoute-sim.mjs
import fs from 'node:fs';
import { createEcoute, poids } from '../src/jour/ecoute.mjs';

const Q = JSON.parse(fs.readFileSync(new URL('../data/quran.data.json', import.meta.url), 'utf8'));
const PAUSE = /^[ۖ-ۜ۞۩]+$/;
function page(s, a0, a1) {
  const out = [], v = Q.ar[s - 1].split('\n');
  for (let a = a0; a <= a1; a++) {
    const t = v[a - 1].split(' ').filter(Boolean);
    t.forEach((w, k) => {
      if (PAUSE.test(w)) { if (out.length) out[out.length - 1].fin = Math.max(out[out.length - 1].fin, 1); return; }
      out.push({ raw: w, fin: 0 });
    });
    out[out.length - 1].fin = 2;
  }
  return out;
}
let seed = 7; const r = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;

function essai(mots, vrai, opts = {}) {
  // Chronologie vraie : [début, fin] de chaque mot, pauses entre.
  const T = []; let t = 1.5;
  mots.forEach((m, i) => {
    const d = poids(m.raw) / vrai * (0.7 + r() * 0.6) * (opts.biais ? 1 + 0.25 * Math.sin(i / 9) : 1);
    T.push([t, t + d]); t += d;
    if (m.fin === 2) t += 0.8 + r() * 0.8;
    else if (m.fin === 1 && r() < 0.5) t += 0.5 + r() * 0.4;
    else if (r() < (opts.souffle || 0.03)) t += 0.5 + r() * 0.3;      // respiration hors signe
    else if (r() < 0.25) t += 0.08;                                   // petite coupure entre deux mots
  });
  const E = createEcoute(mots, opts.cadence);
  let lvl = 0, err = 0, n = 0, max = 0, k = 0;
  const dt = 1 / 60;
  for (let now = 0; now < t + 1; now += dt) {
    while (k < T.length && T[k][1] < now) k++;
    const parle = k < T.length && now >= T[k][0];
    const brut = parle ? 0.18 + 0.1 * Math.sin(now * 23) + r() * 0.05 : (opts.bruit || 0.006) * (0.6 + r());
    lvl = lvl * 0.85 + brut * 0.15;
    const c = E.step(dt, lvl);
    const v = k >= T.length ? mots.length : now < T[k][0] ? k : k + (now - T[k][0]) / (T[k][1] - T[k][0]);
    if (now > 1.5) { const e = Math.abs(c - v); err += e; n++; max = Math.max(max, e); }
  }
  return `vrai ${vrai.toFixed(1)} t/s  durée ${t.toFixed(0)} s  écart moyen ${(err / n).toFixed(2)} mots  max ${max.toFixed(1)}  cadence apprise ${E.cadence.toFixed(2)}`;
}
const P3 = page(2, 6, 16), P50 = page(3, 1, 9);
console.log('page 3 :', P3.length, 'mots, poids moyen', (P3.reduce((s, m) => s + poids(m.raw), 0) / P3.length).toFixed(2));
for (const v of [2.5, 3.5, 4.5, 6, 7.5]) console.log(' ', essai(P3, v));
for (const [nom, o] of [['simple', {}], ['rythme irrégulier', { biais: 1 }], ['respirations fréquentes', { souffle: 0.08 }], ['salle bruyante', { bruit: 0.03 }], ['tout à la fois', { biais: 1, souffle: 0.08, bruit: 0.03 }]]) {
  console.log(nom);
  for (const v of [3, 5]) console.log(' ', essai(P50, v, o));
}
// Tirages nombreux : distribution de l'écart moyen.
{
  const res = [];
  for (let k = 0; k < 60; k++) {
    seed = 1000 + k * 77;
    const v = 2.4 + r() * 4;
    const P = k % 2 ? P3 : P50;
    const s = essai(P, v, { biais: 1, souffle: 0.02 + r() * 0.05, bruit: 0.004 + r() * 0.03 });
    res.push(+s.match(/moyen ([\d.]+)/)[1]);
  }
  res.sort((a, b) => a - b);
  console.log('60 récitations : écart moyen médian', res[30], ' 80 %', res[48], ' 95 %', res[57], ' pire', res[59], ' sous 2 mots :', res.filter((x) => x < 2).length);
}
