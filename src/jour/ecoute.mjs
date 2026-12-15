/* Suivi de la voix par l'écoute, sans reconnaissance vocale.
 *
 * Principe : une fois la récitation commencée, on récite dans l'ordre. Le
 * micro ne dit pas quels mots sont prononcés, mais il dit quand la voix porte
 * et quand elle se tait. On avance donc dans le texte tant que la voix porte,
 * à une cadence mesurée en « temps » (une syllabe brève = 1, une longue = 2,
 * un madd davantage), et on se recale à chaque respiration : une pause tombe
 * presque toujours sur une fin de verset ou un signe d'arrêt. La distance
 * parcourue entre deux pauses corrige la cadence, qui s'apprend ainsi en
 * quelques versets et se garde d'une page à l'autre.
 *
 * Une pause seule est ambiguë (un verset lu lentement, ou deux lus vite ?).
 * On garde donc plusieurs hypothèses en parallèle, chacune avec sa position et
 * sa cadence, et chaque nouvelle pause les départage : la bonne est celle dont
 * la cadence reste la même d'un verset à l'autre. L'affichage suit la meilleure.
 */

const BREVES = /[ً-ِ]/g;          // tanwin, fatha, damma, kasra
const LONGUES = /[اىٰوي](?![ً-ْٰ])/g;   // alif, waw, ya de prolongation
const MADD = /ٓ/g, CHADDA = /ّ/g;
const ARRET = /[ۖ-ۜ]/;            // signes d'arrêt du mushaf

/** Durée d'un mot, en temps de récitation. */
export function poids(mot) {
  const n = (re) => (mot.match(re) || []).length;
  return Math.max(1, n(BREVES) + n(LONGUES) + 3 * n(MADD) + 0.5 * n(CHADDA));
}

/**
 * mots : [{ raw, fin }] dans l'ordre de la page ; fin = 2 en fin de verset,
 * 1 après un signe d'arrêt, 0 sinon. cadence : temps par seconde, si déjà apprise.
 */
export function createEcoute(mots, cadence) {
  const N = mots.length;
  const w = mots.map((m) => poids(m.raw || ''));
  const cum = [0];
  for (let i = 0; i < N; i++) cum.push(cum[i] + w[i]);
  const TOTAL = cum[N];
  const arrets = [];
  for (let i = 0; i < N; i++) {
    const f = mots[i].fin || (ARRET.test(mots[i].raw || '') ? 1 : 0);
    if (f || i === N - 1) arrets.push({ u: cum[i + 1], f: i === N - 1 ? 2 : f });
  }

  const R0 = cadence > 0 ? cadence : 3.6;   // temps par seconde
  // Une cadence invraisemblable coûte : on s'attend à celle déjà apprise, sinon à une récitation posée.
  const SIG0 = cadence > 0 ? 0.3 : 0.45;
  const total = (h) => h.cout;
  // Hypothèses : position u, dernier recalage, cadence, nombre de mesures, coût.
  let H = [{ u: 0, ancre: 0, T: 0, rate: R0, v: SIG0 * SIG0, n: 0, cout: 0 }];
  let vu = 0;                   // position affichée
  let voixDepuis = 0;           // durée de voix depuis la dernière pause prise en compte
  let bruit = 1, crete = 0, voix = false, tenu = 0, silence = 0, commence = false, pauseVue = true;

  const mot = (x) => {
    if (x >= TOTAL) return N;
    let lo = 0, hi = N;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= x) lo = m; else hi = m; }
    return lo + (x - cum[lo]) / w[lo];
  };
  /** Coût de passer des arrêts sans s'y arrêter, entre deux positions. */
  const sautes = (a, b) => {
    let c = 0;
    for (const s of arrets) if (s.u > a + 0.5 && s.u < b - 0.5) c += s.f === 2 ? 1.2 : 0.12;
    return c;
  };

  let avant = null;             // hypothèses d'avant la pause, pour la rejuger si elle dure
  function pause(longue) {
    // Une respiration : chaque hypothèse propose où elle a pu tomber. Une pause
    // longue est le plus souvent une fin de verset ; une courte, un signe d'arrêt
    // ou un simple souffle.
    if (longue) { if (!avant) return; H = avant; avant = null; }
    else {
      if (voixDepuis < 0.8) return;     // trop bref pour rien dire : on cumule
      avant = H.map((h) => ({ ...h }));
    }
    const cFin = longue ? 0 : 0.6, cSigne = longue ? 1 : 0.3, cSouffle = longue ? 2.6 : 1.2;
    const suite = new Map();
    const garde = (cle, h) => { const o = suite.get(cle); if (!o || h.cout < o.cout) suite.set(cle, h); };
    for (const h of H) {
      const T = h.T;
      for (const a of arrets) {
        const d = a.u - h.ancre;
        if (d < 1) continue;
        const obs = d / T;
        if (obs < 1.4) continue;
        if (obs > 9.5) break;
        // Une fois la cadence connue, on ne croit plus à un doublement soudain.
        if (h.n >= 2 && (obs > h.rate * 1.6 || obs < h.rate / 1.6)) continue;
        // Un trajet court mesure mal la cadence : son poids grandit avec la distance.
        const R = 0.0225 + 1 / d, e = Math.log(obs / h.rate), K = h.v / (h.v + R);
        const cout = h.cout + e * e / (2 * (h.v + R)) + (a.f === 2 ? cFin : cSigne) + sautes(h.ancre, a.u);
        garde('a' + a.u, { u: a.u, ancre: a.u, T: 0, rate: h.rate * Math.exp(K * e), v: (1 - K) * h.v + 0.0036, n: h.n + 1, cout, de: h });
      }
      // Respiration hors de tout signe : la position reste celle de la cadence.
      // Le repère d'avant reste le même : la prochaine vraie pause mesurera la cadence sur tout le trajet.
      garde('s' + Math.round(h.u) + ':' + h.ancre, { u: h.u, ancre: h.ancre, T: h.T, rate: h.rate, v: h.v, n: h.n, cout: h.cout + cSouffle, de: h });
    }
    // La lignée déjà affichée garde la main tant qu'une autre n'est pas nettement meilleure.
    const tete = H[0];
    for (const h of suite.values()) if (h.de !== tete) h.cout += 0.9;
    H = [...suite.values()].sort((a, b) => total(a) - total(b)).slice(0, 24);
    for (const h of H) { if (h.de !== tete) h.cout -= 0.9; delete h.de; }
    const c0 = H[0].cout; for (const h of H) h.cout -= c0;
    voixDepuis = 0;
  }

  return {
    get total() { return N; },
    get cadence() { return H[0].rate; },
    get appris() { return H[0].n; },
    get voix() { return voix; },
    get commence() { return commence; },
    /** dt en secondes, niveau du micro (0 à 1). Renvoie la position en mots. */
    step(dt, niveau) {
      // Bruit de fond : il descend vite vers le niveau, remonte lentement (et
      // presque pas pendant la voix). Le seuil se place entre ce fond et les
      // crêtes récentes de la voix : il s'adapte à la pièce et à la distance du micro.
      if (bruit > 0.99) bruit = niveau;
      bruit += (niveau - bruit) * Math.min(1, dt / (niveau < bruit ? 0.3 : voix ? (tenu > 25 ? 3 : 30) : 2));
      crete = Math.max(niveau, crete * Math.exp(-dt / 10));
      const ecart = Math.max(0, crete - bruit);
      const seuil = bruit + Math.max(0.012, 0.25 * ecart);
      const actif = niveau > (voix ? bruit + Math.max(0.009, 0.17 * ecart) : seuil);
      if (actif) { tenu += dt; silence = 0; } else { silence += dt; if (silence > 0.18) tenu = 0; }
      voix = tenu > 0.12 && silence <= 0.18;
      if (voix) {
        commence = true; pauseVue = false; voixDepuis += dt;
        let tri = false;
        for (const h of H) {
          // Une hypothèse déjà arrivée au bout n'explique pas une voix qui continue.
          h.T += dt;
          if (h.u >= TOTAL) { h.cout += dt * 1.5; tri = true; } else h.u = Math.min(TOTAL, h.u + h.rate * dt);
        }
        if (tri) H.sort((a, b) => total(a) - total(b));
      }
      if (!voix && commence && !pauseVue && silence > 0.42) { pauseVue = true; pause(false); }
      if (!voix && pauseVue && avant && silence > 0.95) pause(true);
      if (voix) avant = null;
      // L'affichage glisse vers la meilleure hypothèse, sans jamais reculer.
      const u = H[0].u;
      if (u > vu) vu += (u - vu) * (1 - Math.exp(-dt / (voix ? 0.12 : 0.3)));
      // Si l'on s'était trompé de plus de deux mots, on revient en douceur.
      else if (u < vu - 9) vu += (u - vu) * (1 - Math.exp(-dt / 0.6));
      return mot(vu);
    },
    /** Recale sur le mot i (toucher : ferme ; reconnaissance vocale : souple). */
    seek(i, ferme) {
      const x = cum[Math.max(0, Math.min(N, Math.round(i)))];
      const h = H[0];
      let rate = h.rate, n = h.n; const v = h.v;
      if (!ferme && h.T > 1.5 && x > h.ancre + 2) {
        const obs = (x - h.ancre) / h.T;
        if (obs > 1.4 && obs < 9.5) { rate = n ? rate * 0.6 + obs * 0.4 : obs; n++; }
      }
      H = [{ u: x, ancre: x, T: 0, rate, v, n, cout: 0 }];
      if (ferme || x > vu) vu = x;
      voixDepuis = 0; commence = commence || i > 0;
    },
    get position() { return mot(H[0].u); },
  };
}
