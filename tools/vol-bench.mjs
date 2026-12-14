// Banc d'essai hors écran : fait voler chaque trajectoire et mesure la lisibilité du mot lu.
const fn = function () { return P; };
const P = new Proxy(fn, { get: (t, k) => k === 'measureText' ? ((s) => ({ width: 55 + (s.charCodeAt(0) * 37 % 90) })) : k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : P, set: () => true, apply: () => P });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: (k) => (k === '2d' ? P : null), style: {}, addEventListener() {} }) };
globalThis.window = globalThis;
const origWarn = console.warn; console.warn = () => {};
const m = await import(new URL('../src/jour/vol.mjs', import.meta.url).href);
const N = +process.env.N || 150, pace = +process.env.PACE || 1.2;
const only = process.env.ONLY ? process.env.ONLY.split(',').map(Number) : null;
const rows = [];
const NA = +process.env.ALEA || 0;
for (let vi = 1; vi <= (NA || m.VARIATIONS); vi++) {
  const monde = process.env.MONDE;
  if (only && !only.includes(vi)) continue;
  const vol = m.createVol({});
  const words = Array.from({ length: N }, (_, i) => ({ t: String.fromCharCode(0xFB51 + (i * 7) % 150), wi: i }));
  await vol.setPage({ fontUrl: '', family: 'x', words, variant: NA ? 0 : vi, alea: vi * 7919, seed: 3, monde });
  const W = 1080, H = 1920; let now = 1000, cur = 0, bad = { mirror: 0, tilt: 0, side: 0, big: 0, small: 0, cut: 0 }, n = 0, prev = null, jerk = 0, worst = {};
  const mins = { along: 9, upright: 9, facing: 9, inside: 9, width: 9, em: 9, clearance: 99 }; let maxW = 0;
  while (cur < N - 0.5) {
    // récitation : avance, avec une pause de 2 s toutes les 12 s
    const tt = (now / 1000) % 12; if (tt < 10) cur += pace / 30;
    if (process.env.JUMP && Math.floor(now / 1000) % 9 === 8 && Math.floor((now - 34) / 1000) % 9 !== 8) cur = Math.min(N - 1, Math.floor(cur) + 9);
    vol.draw(P, W, H, { cursor: cur, level: 0.2, now, line: true, family: 'x' });
    now += 1000 / 30;
    const s = vol.stat; if (!s || now < 3500) continue;
    n++;
    if (s.along < 0.5) bad.mirror++; if (s.upright < 0.6) bad.tilt++; if (s.facing < 0.3) bad.side++;
    if (s.width > 0.8) bad.big++; if (s.em < 0.11) bad.small++; if (s.inside < 0) bad.cut++;
    for (const k in mins) if (s[k] < mins[k]) { mins[k] = s[k]; worst[k] = cur; }
    maxW = Math.max(maxW, s.width);
    if (prev) jerk = Math.max(jerk, Math.abs(s.along - prev.along) + Math.abs(s.upright - prev.upright));
    prev = s;
  }
  const pc = (x) => (100 * x / n).toFixed(0).padStart(3);
  rows.push(`${String(vi).padStart(2)} miroir${pc(bad.mirror)}% penché${pc(bad.tilt)}% profil${pc(bad.side)}% gros${pc(bad.big)}% petit${pc(bad.small)}% coupé${pc(bad.cut)}% | min along ${mins.along.toFixed(2)}@${(worst.along||0).toFixed(0)} up ${mins.upright.toFixed(2)} face ${mins.facing.toFixed(2)} em ${mins.em.toFixed(2)} w ${mins.width.toFixed(2)}..${maxW.toFixed(2)} saut ${jerk.toFixed(2)} sol ${mins.clearance.toFixed(1)}`);
}
console.log(rows.join('\n'));
