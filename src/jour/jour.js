/* Une page par jour — enregistre la récitation d'une page du mushaf en vidéo
   verticale 1080x1920, puis l'envoie vers Metricool ou la partage.

   La vidéo est fabriquée pendant la récitation : le canvas affiché EST l'image
   enregistrée, et le récitant avance d'un verset en touchant l'écran. Il n'y a
   donc aucun rendu après coup, et ce qu'il voit est exactement ce qui part. */
(function () {
  'use strict';

  const START = new Date(2026, 11, 14);   // jour 1 = page 1
  const RAMADAN = new Date(2027, 1, 8);   // premier jour de jeûne prévu (à confirmer)
  const DAYS = Math.round((RAMADAN - START) / 864e5);
  const HANDLE = '@al_balaghi';
  const W = 1080, H = 1920;
  const LONG = 60;               // mots arabes au-delà desquels un verset est découpé
  const PAUSE = /[\u06D6-\u06DC]/;

  const $ = (id) => document.getElementById(id);
  const store = {
    get(k, d) { try { const v = localStorage.getItem('jour:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('jour:' + k, JSON.stringify(v)); } catch (e) { /* stockage indisponible */ } },
  };

  const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
  const dayIndex = () => Math.round((today() - START) / 864e5);
  const arDigits = (n) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);

  let Q = null;                 // corpus
  let page = Math.min(Math.max(dayIndex() + 1, 1), 604);
  let items = [];               // cartes de la page : couverture, basmala, versets
  let cur = 0, prevIdx = 0, switchedAt = 0;
  let mode = 'ready';           // ready | rec | done
  let level = 0;
  let showFr = store.get('trad', true);
  // page : la vraie page du mushaf ; vol : le verset en vol, en 3D ; verset : un verset par écran
  let mode2 = store.get('style', 'vol');   // à l'ouverture : la scène en vol
  if (mode2 !== 'verset' && mode2 !== 'vol') mode2 = 'page';
  let sheet = null;             // mise en page QPC de la page courante

  const cv = $('cv');
  const g0 = cv.getContext('2d');
  let g = g0;                   // contexte de dessin courant (vidéo, ou bandeau de la version relief)
  const pageLike = () => mode2 !== 'verset';

  /* Version « relief » : fabriquée après l'enregistrement, en rejouant la
     récitation (son + chronologie du surlignage) dans une scène 3D où chaque
     mot est extrudé. Le module WebGL n'est chargé qu'à ce moment-là. */
  let relief = null, reliefLoading = null;
  const layer = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  function withCtx(c, fn) { const prev = g; g = c.getContext('2d'); g.save(); try { fn(); } finally { g.restore(); g = prev; } }
  function ensureRelief() {
    if (relief) return Promise.resolve(relief);
    if (!reliefLoading) {
      reliefLoading = import(window.__RELIEF__).then((m) => { relief = m.createRelief($('gl')); return relief; })
        .catch((e) => { reliefLoading = null; throw e; });
    }
    return reliefLoading;
  }

  /* « Le verset en vol » : les mots de la page volent en 3D sur une
     trajectoire organique, et la caméra avance au rythme de la voix. Le
     module (three.js) n'est chargé qu'en choisissant ce mode. */
  // Trajectoires gardées : celles qui passent le banc d'essai (docs/jour.md) sans
  // aucun mot à l'envers, penché, de profil ou coupé, même quand la voix saute
  // des mots. Les n° 8, 10, 14, 15 et 19 ont été retirées.
  const VOL_OK = [1, 2, 3, 4, 5, 6, 7, 9, 11, 12, 13, 16, 17, 18, 20];
  const VOL_AUTO = [4, 2, 17, 12, 5, 1, 9, 3, 18, 6, 13, 20, 7, 16, 11];   // en alternance, d'un jour à l'autre
  let volMod = null;
  let vol = null, volLoading = null, volKey = '', volLine = store.get('volLine', true), volVar = store.get('volVar', 0);
  /* Les mondes : Univers (toutes les trajectoires gardées) et les paysages,
     qui ont un sol et ne se volent qu'avec les trajectoires « couloir ». */
  const MONDES = [['univers', 'Univers', 'Étoiles, Terre et Lune'], ['desert', 'Désert', 'Dunes à l’heure dorée'], ['vallee', 'Rivière et montagnes', 'Une rivière entre les sommets'],
    ['ocean', 'Océan', 'Le large, soleil bas'], ['ciel', 'Ciel', 'Au-dessus des nuages'], ['foret', 'Forêt', 'Sapins dans la brume'], ['neige', 'Neige', 'Nuit polaire, aurore']];
  const COULOIRS = [21, 22, 23, 24, 25];
  // La trajectoire est tirée au hasard : un nouveau tirage à chaque page et après chaque vidéo.
  const tirage = () => Math.floor(Math.random() * 1e9);
  let volAlea = tirage();
  let volMonde = store.get('monde', 'univers');
  if (!MONDES.some((m) => m[0] === volMonde)) volMonde = 'univers';
  const volList = () => (volMonde === 'univers' ? VOL_OK : COULOIRS);
  const volAuto = () => { const L = volMonde === 'univers' ? VOL_AUTO : COULOIRS; return L[(page - 1) % L.length]; };
  const volVariant = () => (volList().includes(volVar) ? volVar : volAuto());
  function ensureVol() {
    if (vol) return Promise.resolve(vol);
    if (!volLoading) {
      volLoading = import(window.__VOL__).then((m) => {
        volMod = m;
        window.__volStat = () => vol && vol.stat;
        const T = `${window.__SPACE__}/`;
        vol = m.createVol({ day: T + 'earth_atmos_2048.jpg', night: T + 'earth_lights_2048.png', spec: T + 'earth_specular_2048.jpg', clouds: T + 'earth_clouds_1024.jpg', moon: T + 'moon_1024.jpg' });
        return vol;
      }).catch((e) => { volLoading = null; throw e; });
    }
    return volLoading;
  }
  /** Prépare la scène en vol de la page affichée (une fois par page et variation). */
  let volPrep = Promise.resolve();
  function prepVol() {
    if (mode2 !== 'vol' || !sheet || sheet.p !== page) return Promise.resolve();
    const key = `${page}:${volAlea}:${volMonde}`;
    if (key === volKey) return volPrep;
    volKey = key;
    const idx = expectedIndex();
    const words = [];
    let last = 0;
    for (const l of sheet.lines) {
      if (!l.w) continue;
      l.w.forEach(([glyph, s, a], i) => {
        const n = versesOf(s).ar[a - 1].split(' ').filter((w) => w && !PAUSE_ONLY.test(w)).length;
        const wi = idx.get(`${s}:${a}:${Math.min(l.ks[i], n - 1)}`);
        last = wi == null ? last : wi;
        words.push({ t: glyph, wi: last });
      });
    }
    const p = page;
    volPrep = ensureVol()
      .then((v) => v.setPage({ fontUrl: `${MUSHAF}/fonts/p${pad3(p)}.woff2`, family: sheet.name, words, variant: 0, alea: volAlea, seed: p, monde: volMonde }))
      .catch((e) => { volKey = ''; console.warn(e); fail('Le mode en vol n’a pas pu se charger. Vérifie la connexion.'); throw e; });
    volPrep.catch(() => {});
    return volPrep;
  }

  /* ------------------------------------------------------------ Corpus */

  const surah = (s) => Q.surahs[s - 1];
  const versesOf = (() => {
    const cache = {};
    return (s) => cache[s] || (cache[s] = { ar: Q.ar[s - 1].split('\n'), fr: Q.fr[s - 1].split('\n') });
  })();

  function pageRange(p) {
    const [, s, a] = Q.page[p - 1];
    let end;
    if (p < 604) {
      const [, s2, a2] = Q.page[p];
      end = a2 > 1 ? [s2, a2 - 1] : [s2 - 1, surah(s2 - 1).n];
    } else end = [114, 6];
    return { from: [s, a], to: end };
  }

  function buildItems(p) {
    const { from, to } = pageRange(p);
    const out = [{ kind: 'cover', s: from[0] }];
    let [s, a] = from;
    for (;;) {
      if (a === 1 && surah(s).pre) out.push({ kind: 'basmala', s });
      const v = versesOf(s);
      const words = arWords(v.ar[a - 1]);
      if (words.length <= LONG || pageLike()) out.push({ kind: 'verse', s, a, ar: v.ar[a - 1], fr: v.fr[a - 1] });
      else {
        // Verset trop long pour un écran : découpé en parties, de préférence
        // juste après un signe de pause, et sans traduction (elle ne se
        // découpe pas fidèlement au même endroit).
        const parts = Math.ceil(words.length / 45), size = words.length / parts, chunks = [];
        let from = 0;
        for (let k = 1; k < parts; k++) {
          let cut = Math.round(k * size);
          for (let d = 0; d <= 6; d++) {
            if (PAUSE.test(words[cut - 1 + d] || '')) { cut += d; break; }
            if (PAUSE.test(words[cut - 1 - d] || '')) { cut -= d; break; }
          }
          chunks.push(words.slice(from, cut).join(' ')); from = cut;
        }
        chunks.push(words.slice(from).join(' '));
        chunks.forEach((c, k) => out.push({ kind: 'verse', s, a, ar: c, fr: '', part: k + 1, parts, last: k === parts - 1 }));
      }
      if (s === to[0] && a === to[1]) break;
      a++;
      if (a > surah(s).n) { s++; a = 1; }
    }
    return out;
  }

  const frName = (s) => surah(s).tr;
  function rangeLabel(p) {
    const { from, to } = pageRange(p);
    if (from[0] === to[0]) return `${frName(from[0])}, versets ${from[1]} à ${to[1]}`;
    return `${frName(from[0])} ${from[1]} à ${frName(to[0])} ${to[1]}`;
  }

  /* ----------------------------------------------------------- Rendu */

  const C = { bg0: '#0B1220', bg1: '#101A24', ink: '#F0EBDF', sub: '#A9B4C2', gold: '#C9A25C' };
  const AR = '"Amiri Quran", "Amiri", serif';
  const FR = 'Spectral, Georgia, serif';
  const UI = '"IBM Plex Sans", system-ui, sans-serif';

  // Trame géométrique (étoiles à huit branches), dessinée une fois.
  const pattern = (() => {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const p = c.getContext('2d');
    const grd = p.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, C.bg0); grd.addColorStop(1, C.bg1);
    p.fillStyle = grd; p.fillRect(0, 0, W, H);
    p.strokeStyle = 'rgba(201,162,92,.07)'; p.lineWidth = 2;
    const step = 180, r = 54;
    for (let y = -step; y < H + step; y += step) {
      for (let x = -step; x < W + step; x += step) {
        const cx = x + ((y / step) % 2 ? step / 2 : 0);
        for (const rot of [0, Math.PI / 4]) {
          p.beginPath();
          for (let k = 0; k < 4; k++) {
            const t = rot + k * Math.PI / 2;
            p.lineTo(cx + r * Math.cos(t) - r * Math.sin(t), y + r * Math.sin(t) + r * Math.cos(t));
          }
          p.closePath(); p.stroke();
        }
      }
    }
    // Voile au centre : la trame s'efface derrière le texte.
    const v = p.createRadialGradient(W / 2, H / 2, 100, W / 2, H / 2, 820);
    v.addColorStop(0, 'rgba(11,18,32,.92)'); v.addColorStop(1, 'rgba(11,18,32,0)');
    p.fillStyle = v; p.fillRect(0, 0, W, H);
    return c;
  })();

  /** Les signes de pause isolés restent collés au mot qui les précède. */
  function arWords(text) {
    const out = [];
    for (const w of text.split(' ')) {
      if (out.length && (/^[\u06D6-\u06DC\u06DE\u06E9]+$/.test(w) || w[0] === '\u06DD')) out[out.length - 1] += ' ' + w;
      else if (w) out.push(w);
    }
    return out;
  }

  function wrap(words, maxW, sep) {
    const lines = []; let line = '';
    for (const w of words) {
      const t = line ? line + sep + w : w;
      if (line && g.measureText(t).width > maxW) { lines.push(line); line = w; } else line = t;
    }
    if (line) lines.push(line);
    return lines;
  }

  /** Plus grande taille qui fait tenir le texte dans la boîte. */
  function fit(words, font, sizes, maxW, maxH, lh, sep) {
    for (const size of sizes) {
      g.font = `${size}px ${font}`;
      const lines = wrap(words, maxW, sep);
      if (lines.length * size * lh <= maxH) return { size, lines, ok: true };
    }
    const size = sizes[sizes.length - 1];
    g.font = `${size}px ${font}`;
    return { size, lines: wrap(words, maxW, sep), ok: false };
  }

  const layoutCache = new Map();
  function layout(it) {
    const key = `${it.kind}:${it.s}:${it.a || 0}:${it.part || 0}:${showFr}`;
    if (layoutCache.has(key)) return layoutCache.get(key);
    const marker = it.parts && !it.last ? '' : ' \u06DD' + arDigits(it.a);
    const ar = it.kind === 'basmala' ? Q.basmala.ar : it.ar + marker;
    const fr = it.kind === 'basmala' ? Q.basmala.fr : it.fr;
    const sizes = [92, 84, 76, 68, 62, 56, 50, 46, 42];
    let A = null, F = null;
    if (showFr && fr) {
      A = fit(arWords(ar), AR, sizes, 940, 760, 1.75, ' ');
      F = fit(fr.split(' '), FR, [42, 38, 35, 32, 29, 26], 900, 1240 - A.lines.length * A.size * 1.75, 1.35, ' ');
      // Traduction sacrifiée plutôt qu'un texte arabe minuscule ou qui déborde.
      if (!A.ok || !F.ok || A.size < 56) F = null;
    }
    if (!F) A = fit(arWords(ar), AR, sizes, 940, 1160, 1.75, ' ');
    const out = { A, F };
    layoutCache.set(key, out);
    return out;
  }

  function drawCard(it, alpha) {
    g.save();
    g.globalAlpha = alpha;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (it.kind === 'cover') {
      const sur = surah(it.s);
      g.fillStyle = C.gold;
      g.font = `110px ${AR}`;
      g.fillText(`سورة ${sur.ar}`, W / 2, 700);
      g.font = `300px ${FR}`;
      g.fillStyle = C.ink;
      g.fillText(String(page), W / 2, 980);
      g.font = `46px ${FR}`;
      g.fillStyle = C.sub;
      g.fillText(rangeLabel(page), W / 2, 1200);
      g.restore();
      return;
    }
    const { A, F } = layout(it);
    const aH = A.lines.length * A.size * 1.75;
    const fH = F ? F.lines.length * F.size * 1.35 + 60 : 0;
    let y = 960 - (aH + fH) / 2 + A.size * 0.875;
    g.direction = 'rtl';
    g.fillStyle = C.ink;
    g.font = `${A.size}px ${AR}`;
    for (const l of A.lines) { g.fillText(l, W / 2, y); y += A.size * 1.75; }
    if (F) {
      g.direction = 'ltr';
      y += 60 - A.size * 0.875 + F.size * 0.675;
      g.fillStyle = C.sub;
      g.font = `italic ${F.size}px ${FR}`;
      for (const l of F.lines) { g.fillText(l, W / 2, y); y += F.size * 1.35; }
    }
    g.restore();
  }

  /* --------------------------------------------- Page du mushaf (QPC V1) */

  const MUSHAF = window.__MUSHAF__;
  const pad3 = (n) => String(n).padStart(3, '0');
  const fontsReady = {};
  function face(name, file) {
    if (!fontsReady[name]) {
      const f = new FontFace(name, `url(${MUSHAF}/fonts/${file})`);
      fontsReady[name] = f.load().then((ff) => { document.fonts.add(ff); return true; });
    }
    return fontsReady[name];
  }

  async function loadSheet(p) {
    const name = `QPC1_p${pad3(p)}`;
    const [data] = await Promise.all([
      fetch(`${MUSHAF}/pages/${pad3(p)}.json`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
      face(name, `p${pad3(p)}.woff2`), face('QPC1_BSML', 'bsml.ttf'), face('QPC_SURAHS', 'surahs.ttf'),
    ]);
    if (p !== page) return;
    // Taille commune : la ligne la plus large tient dans le cadre.
    const BOXW = 940, special = p <= 2;
    g.font = `100px ${name}`;
    const gap0 = special ? 26 : 12;
    let widest = 0;
    for (const l of data.l) {
      if (!l.w) continue;
      const wsum = l.w.reduce((t, w) => t + g.measureText(w[0]).width, 0) + gap0 * (l.w.length - 1);
      widest = Math.max(widest, wsum);
    }
    const size = Math.min(special ? 76 : 64, Math.floor(100 * BOXW / widest));
    g.font = `${size}px ${name}`;
    const rank = {};
    const lines = data.l.map((l) => {
      if (!l.w) return l;
      const widths = l.w.map((w) => g.measureText(w[0]).width);
      // Rang du mot dans son verset : sert au suivi de la voix, mot à mot.
      const ks = l.w.map((w) => { const key = w[1] + ':' + w[2]; const k = rank[key] || 0; rank[key] = k + 1; return k; });
      return { w: l.w, widths, ks, sum: widths.reduce((a, b) => a + b, 0) };
    });
    sheet = { p, name, size, lines, special };
    prepVol();
  }

  function drawPage() {
    if (!sheet || sheet.p !== page) {
      g.textAlign = 'center'; g.fillStyle = C.sub; g.font = `36px ${UI}`;
      g.fillText('Chargement de la page…', W / 2, 960);
      return;
    }
    const it = items[cur] || {};
    const hiS = it.kind === 'verse' ? it.s : -1, hiA = it.kind === 'verse' ? it.a : -1;
    const hiB = it.kind === 'basmala' ? it.s : -1;
    const hiK = (trackOn || ecoute || replay) && it.kind === 'verse' && heard && heard.s === it.s && heard.a === it.a ? heard.k : -1;
    const hiN = it.kind === 'verse' ? versesOf(it.s).ar[it.a - 1].split(' ').filter((w) => !PAUSE_ONLY.test(w)).length : 0;
    const { name, size, lines, special } = sheet;
    const sweep = Boolean((sr && target) || (ecoute && ecoute.commence) || (replay && replay.gen && replay.sweep));
    const hiNs = {};
    if (sweep) for (const e of expected) if (e.a) hiNs[e.s + ':' + e.a] = e.k + 1;
    const top = 400, bottom = 1590, X1 = W - 70, BOXW = 940;
    const pitch = special ? Math.min(118, (bottom - top) / lines.length) : (bottom - top) / 15;
    let y = special ? (top + bottom) / 2 - (pitch * lines.length) / 2 + pitch / 2 : top + pitch / 2;

    // Cadre du mushaf.
    g.strokeStyle = 'rgba(201,162,92,.55)'; g.lineWidth = 2;
    g.strokeRect(40, top - 34, W - 80, bottom - top + 68);
    g.strokeStyle = 'rgba(201,162,92,.25)'; g.lineWidth = 1;
    g.strokeRect(50, top - 24, W - 100, bottom - top + 48);

    g.textBaseline = 'middle';
    let nextSurah = 0;
    for (const l of lines) {
      if (l.h) {
        nextSurah = l.h;
        g.strokeStyle = C.gold; g.lineWidth = 2;
        const hy = y - pitch * 0.36, hh = pitch * 0.72;
        g.strokeRect(70, hy, W - 140, hh);
        g.fillStyle = 'rgba(201,162,92,.08)'; g.fillRect(70, hy, W - 140, hh);
        g.textAlign = 'center'; g.fillStyle = C.gold;
        // La police compose le nom calligraphié à partir du numéro « 003 ».
        g.direction = 'ltr';
        g.font = `${Math.round(pitch * 1.25)}px QPC_SURAHS`;
        g.fillText(pad3(l.h), W / 2, y + 4);
      } else if (l.b) {
        g.textAlign = 'center';
        g.fillStyle = hiB === nextSurah ? C.gold : C.ink;
        g.font = `${Math.round(size * 0.9)}px QPC1_BSML`;
        g.fillText(l.b, W / 2, y);
      } else {
        g.font = `${size}px ${name}`;
        g.textAlign = 'right';
        const n = l.w.length;
        const gap = special ? size * 0.3 : n > 1 ? (BOXW - l.sum) / (n - 1) : 0;
        let x = special ? W / 2 + (l.sum + gap * (n - 1)) / 2 : X1;
        if (!special && n === 1) x = W / 2 + l.sum / 2;
        for (let i = 0; i < n; i++) {
          const [glyph, s, a] = l.w[i];
          const inVerse = s === hiS && a === hiA;
          if (sweep) {
            // Balayage continu : la partie déjà récitée du mot se remplit d'or,
            // de droite à gauche, et une lueur marque l'endroit où en est la voix.
            const wi = glyphIndex.get(`${s}:${a}:${Math.min(l.ks[i], (hiNs[s + ':' + a] || 1) - 1)}`);
            const done = wi === undefined ? 0 : Math.max(0, Math.min(1, cursor - wi));
            const wd = l.widths[i];
            g.fillStyle = done >= 1 && inVerse ? C.gold : C.ink;
            g.fillText(glyph, x, y);
            if (done > 0 && done < 1) {
              const hx = x - wd * done;
              g.save();
              g.beginPath(); g.rect(hx, y - pitch, x - hx + 2, pitch * 2); g.clip();
              g.fillStyle = '#FFE3A3'; g.shadowColor = 'rgba(255,214,130,.9)'; g.shadowBlur = 18;
              g.fillText(glyph, x, y);
              g.restore();
              const halo = g.createRadialGradient(hx, y, 2, hx, y, pitch * 0.7);
              halo.addColorStop(0, 'rgba(255,226,160,.45)'); halo.addColorStop(1, 'rgba(255,226,160,0)');
              g.fillStyle = halo; g.fillRect(hx - pitch, y - pitch, pitch * 2, pitch * 2);
            }
            x -= l.widths[i] + gap;
            continue;
          }
          const isWord = inVerse && hiK >= 0 && Math.min(l.ks[i], hiN - 1) === hiK;
          g.fillStyle = isWord ? '#FFE3A3' : inVerse ? C.gold : C.ink;
          if (isWord) { g.shadowColor = 'rgba(255,214,130,.85)'; g.shadowBlur = 24; }
          g.fillText(glyph, x, y);
          g.shadowBlur = 0;
          x -= l.widths[i] + gap;
        }
      }
      y += pitch;
    }
  }

  /** Traduction du verset en cours : une ligne discrète au-dessus de la page. */
  const trCache = new Map();
  function drawTranslation(it) {
    if (!showFr) return;
    const text = it.kind === 'verse' ? versesOf(it.s).fr[it.a - 1] : it.kind === 'basmala' ? Q.basmala.fr : '';
    if (!text) return;
    const key = text;
    let lay = trCache.get(key);
    if (!lay) {
      lay = fit(text.split(' '), FR, [30, 28, 26, 24], 940, 3 * 24 * 1.3, 1.3, ' ');
      if (!lay.ok) {
        // Trop long : trois lignes, la dernière coupée.
        lay.lines = lay.lines.slice(0, 3);
        lay.lines[2] = lay.lines[2].replace(/\s*\S*$/, '') + ' …';
      }
      trCache.set(key, lay);
    }
    g.save();
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.direction = 'ltr';
    g.fillStyle = 'rgba(214,220,230,.78)';
    g.font = `italic ${lay.size}px ${FR}`;
    const lh = lay.size * 1.3;
    let y = 262 - ((lay.lines.length - 1) * lh) / 2;
    for (const l of lay.lines) { g.fillText(l, W / 2, y); y += lh; }
    g.restore();
  }

  /** Curseur du vol : la voix pendant l'enregistrement ; avant, une démonstration lente. */
  /** On filme : pendant l'enregistrement, ou pendant qu'une vidéo se génère à partir de lui. */
  const live = () => mode === 'rec' || Boolean(replay && replay.gen);
  function volCursor(now) {
    if (window.__volTest != null) return window.__volTest;
    if (live()) return cursor;
    const n = expectedList.cache || (expectedList.cache = { p: -1, n: 0 });
    if (n.p !== page) { n.p = page; n.n = expectedList().length; }
    const c = ((now / 1000) * 1.3) % Math.max(8, n.n);
    // La démonstration reboucle : on repart net du début, sans traverser la page à l'envers.
    if (c < (n.last || 0) && vol) vol.reset();
    n.last = c;
    return c;
  }

  /* Finesse adaptative : si les images mettent plus de 45 ms en moyenne (moins
     de 22 par seconde), la scène est calculée un cran moins fine. */
  let volQ = 1, volFrames = 0, volSum = 0, volPrev = 0;
  function volQuality(now) {
    const dt = now - volPrev; volPrev = now;
    if (dt > 0 && dt < 400) { volSum += dt; volFrames++; }
    if (volFrames >= 50) {
      if (volSum / volFrames > 45 && volQ > 0.5 && !window.__volNoAdapt) volQ = Math.max(0.5, volQ * 0.82);
      volFrames = 0; volSum = 0;
    }
    return volQ;
  }

  function drawVol(now) {
    const it = items[cur];
    const sc = $('scene');
    if (!vol || !vol.ready || !sheet || sheet.p !== page) {
      g.fillStyle = '#02040A'; g.fillRect(0, 0, W, H);
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = C.sub; g.font = `36px ${UI}`;
      g.fillText('Préparation du vol…', W / 2, 960);
      // Le même message sur la scène plein écran (la vidéo n'est qu'une vignette).
      const k = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.round(innerWidth * k), h = Math.round(innerHeight * k);
      if (sc.width !== w || sc.height !== h) { sc.width = w; sc.height = h; }
      const s2 = sc.getContext('2d');
      s2.fillStyle = '#02040A'; s2.fillRect(0, 0, w, h);
      s2.textAlign = 'center'; s2.textBaseline = 'middle'; s2.fillStyle = C.sub; s2.font = `${Math.round(17 * k)}px ${UI}`;
      s2.fillText('Préparation du vol…', w / 2, h / 2);
      volFrames = 0;
      return;
    }
    // La scène se dessine à la taille de l'écran (plein écran), puis le cadre
    // 9:16 du centre est recopié dans la vidéo, à laquelle on ajoute les textes.
    // Pendant l'enregistrement, on vise un cadre de 1920 px de haut pour que la
    // vidéo soit nette (sinon elle serait agrandie), dans la limite de 3,6
    // millions de pixels ; et si l'appareil peine, la finesse baisse d'un cran.
    const fitH = Math.min(innerHeight, innerWidth * H / W);
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    if (live()) dpr = Math.max(dpr, Math.min(H / fitH, Math.sqrt(3.6e6 / (innerWidth * innerHeight))));
    dpr *= volQuality(now);
    const SWp = Math.max(320, Math.round(innerWidth * dpr)), SHp = Math.max(320, Math.round(innerHeight * dpr));
    if (sc.width !== SWp || sc.height !== SHp) { sc.width = SWp; sc.height = SHp; }
    let cw, ch;
    if (SWp / SHp > W / H) { ch = SHp; cw = Math.round(SHp * W / H); } else { cw = SWp; ch = Math.round(SWp * H / W); }
    const safe = { x: Math.round((SWp - cw) / 2), y: Math.round((SHp - ch) / 2), w: cw, h: ch };
    const sg = sc.getContext('2d');
    vol.draw(sg, SWp, SHp, { cursor: volCursor(now), level, now, line: volLine, family: sheet.name, safe, recording: live() });
    g.drawImage(sc, safe.x, safe.y, safe.w, safe.h, 0, 0, W, H);
    if (!it) return;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = 'rgba(201,162,92,.85)'; g.font = `30px ${UI}`;
    g.fillText(page <= DAYS ? `Une page par jour avant Ramadan · Jour ${page}` : 'Une page par jour', W / 2, 110);
    drawTranslation(it);
    drawFooter(it);
  }

  function draw(now) {
    if (mode2 === 'vol') { drawVol(now); return; }
    g.drawImage(pattern, 0, 0);

    // Halo qui respire avec la voix.
    const r = 420 + level * 900;
    const halo = g.createRadialGradient(W / 2, 960, 40, W / 2, 960, r);
    halo.addColorStop(0, `rgba(201,162,92,${0.05 + level * 0.25})`);
    halo.addColorStop(1, 'rgba(201,162,92,0)');
    g.fillStyle = halo; g.fillRect(0, 0, W, H);

    const it = items[cur];
    if (!it) return;
    const day = page;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = C.gold; g.font = `30px ${UI}`;
    g.fillText(day <= DAYS ? `Une page par jour avant Ramadan · Jour ${day}` : 'Une page par jour', W / 2, pageLike() ? 110 : 150);
    if (it.kind !== 'cover' && !pageLike()) {
      g.direction = 'rtl';
      g.fillStyle = C.ink; g.font = `64px ${AR}`;
      g.fillText(`سورة ${surah(it.s).ar}`, W / 2, 250);
      g.direction = 'ltr';
    }
    if (!pageLike()) { g.fillStyle = 'rgba(201,162,92,.45)'; g.fillRect(W / 2 - 140, 330, 280, 2); }

    if (pageLike()) {
      drawTranslation(it);
      drawPage();
    } else {
    const t = Math.min(1, (now - switchedAt) / 380);
    if (t < 1 && items[prevIdx] && prevIdx !== cur) drawCard(items[prevIdx], 1 - t);
    drawCard(it, t);
    }

    drawFooter(it);
  }

  function drawFooter(it) {
    // Pied : référence, avancée dans la page, signature.
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = C.sub; g.font = `30px ${UI}`;
    const ref = it.kind === 'verse' ? `${frName(it.s)} · verset ${it.a}${it.parts ? ` (${it.part}/${it.parts})` : ''} · page ${page}` : `Page ${page} du mushaf`;
    g.fillText(ref, W / 2, 1690);
    const n = items.length - 1, x0 = 190, bw = W - 380;
    g.fillStyle = 'rgba(240,235,223,.12)'; g.fillRect(x0, 1740, bw, 4);
    g.fillStyle = C.gold; g.fillRect(x0, 1740, bw * (n ? cur / n : 0), 4);
    g.fillStyle = 'rgba(240,235,223,.55)'; g.font = `28px ${UI}`;
    g.fillText(HANDLE, W / 2, 1830);
  }

  // Lueur ambiante de l'interface : la vidéo réduite à 27×48 pixels, 6 fois par seconde.
  const amb = document.getElementById('amb'), ambG = amb && amb.getContext('2d');
  let ambAt = 0;
  // Repère du micro : cinq barres qui bougent avec la voix, et ce que j'en déduis.
  const vuEl = document.getElementById('vu'), vutEl = document.getElementById('vut'), vuBars = vuEl ? [...vuEl.children] : [];
  let silentFor = 0, vuAt = 0, vuTxt = '';
  function meterUI(now) {
    if (!vuEl || mode !== 'rec' || now - vuAt < 50) return;
    const dt = (now - vuAt) / 1000; vuAt = now;
    silentFor = level < 0.0015 ? silentFor + dt : 0;
    const muet = silentFor > 2.5, on = ecoute ? ecoute.voix : level > 0.03;
    vuEl.classList.toggle('on', on && !muet); vuEl.classList.toggle('muet', muet);
    const K = [0.55, 0.85, 1, 0.8, 0.5];
    vuBars.forEach((b, i) => { b.style.height = `${Math.round(4 + Math.min(1, level * 3.2) * 18 * K[i] * (0.75 + 0.25 * Math.sin(now / 90 + i * 1.7)))}px`; });
    const t = muet ? 'Micro muet' : !ecoute ? (on ? 'Micro actif' : 'Silence') : !ecoute.commence ? 'J’écoute, commence' : on ? 'Je t’entends' : 'Pause';
    if (t !== vuTxt) { vuTxt = t; vutEl.textContent = t; }
  }
  function loop(now) {
    meterUI(now);
    if (window.__suiviTest) window.__suiviTest.push([now, cursor, ecoute ? (ecoute.voix ? 1 : 0) : -1, ecoute ? ecoute.cadence : 0, mode]);
    if (ambG && now - ambAt > 160) { ambAt = now; ambG.drawImage(cv, 0, 0, amb.width, amb.height); }
    if (replay && replay.gen) genFrame(now);
    else if (replay) replayFrame(now);
    else {
      stepCursor(now); draw(now);
      // Chronologie de l'enregistrement : rejouée ensuite pour la version relief.
      if (rec && mode === 'rec') timeline.push([(now - recStart) / 1000, cur, cursor, (sr && target) || (ecoute && ecoute.commence) ? 1 : 0]);
    }
    requestAnimationFrame(loop);
  }

  /** Après un toucher, le suivi repart du début du verset affiché. */
  function syncPos() {
    const it = items[cur];
    if (!it || !expected.length) return;
    const j = expected.findIndex((e) => (it.kind === 'basmala' ? e.a === 0 && e.s === it.s : e.s === it.s && e.a === it.a));
    if (j >= 0) { if (ecoute) ecoute.seek(j, true); pos = j; target = j; cursor = j; heardAt = performance.now(); showVerseOf.s = it.s; showVerseOf.a = it.kind === 'basmala' ? 0 : it.a; }
  }

  /* ------------------------------------------------ Suivi de la voix */
  /* La reconnaissance vocale du système (Siri sur iPad) transcrit la
     récitation en arabe ; chaque mot entendu est rapproché des mots attendus
     de la page, dans une petite fenêtre en avant de la position courante. Le
     texte affiché ne vient jamais de la transcription : elle ne fait que
     déplacer le surlignage. Le toucher reste toujours possible. */

  const PAUSE_ONLY = /^[ۖ-ۜ۞۩]+$/;
  let trackOn = store.get('reco', false);     // reconnaissance vocale : en renfort seulement
  let ecouteOn = store.get('ecoute', true);   // suivi par l'écoute du micro
  let ecoute = null;
  let heard = null;             // { s, a, k } : mot reconnu en dernier
  let expected = [];            // mots attendus de la page, dans l'ordre
  let pos = 0;                  // index du prochain mot attendu (confirmé)
  let sr = null;
  // Curseur de lecture continu, en « mots » : 3,4 = 40 % du quatrième mot.
  // Il glisse vers le dernier mot entendu, et un peu au-delà selon la
  // cadence, parce que la reconnaissance arrive avec un temps de retard.
  let target = 0, heardAt = 0, pace = 1.2, cursor = 0, lastT = 0;
  let glyphIndex = new Map();     // "s:a:k" -> rang du mot dans la page
  let noise = 1;                  // bruit de fond du micro, pour distinguer la voix du silence

  function stepCursor(now) {
    const dt = Math.min(0.1, (now - (lastT || now)) / 1000); lastT = now;
    if (mode === 'rec' && ecoute) {
      // Suivi par l'écoute : la voix fait avancer, les pauses recalent.
      // Par petits pas de temps réel, pour ne pas dépendre de la fluidité de l'image.
      let reste = Math.min(1, (now - (ecoute.at || now)) / 1000); ecoute.at = now;
      while (reste > 1e-4) { const d = Math.min(0.03, reste); cursor = ecoute.step(d, level); reste -= d; }
      if (ecoute.commence) {
        const e = expected[Math.min(expected.length - 1, Math.floor(cursor))];
        if (e) { heard = { s: e.s, a: e.a, k: e.k }; showVerseOf(e); }
      }
      return;
    }
    if (mode === 'rec' && recMode === 'vol' && expected.length && (!sr || now - heardAt > 2500)) {
      // En vol, sans reconnaissance vocale (coupée, absente, ou muette depuis
      // un moment), le vol avance au rythme de la voix : il glisse tant que
      // l'on récite et s'arrête dans les silences. Un toucher le recale.
      noise = Math.min(level, noise + dt * 0.01);
      if (level > Math.max(0.025, noise * 2.5) && cursor < expected.length) {
        cursor = Math.min(expected.length, cursor + dt * (sr ? 0.8 : 1.05));
        if (sr) { pos = Math.max(pos, Math.floor(cursor) - 3); target = Math.max(target, Math.floor(cursor) - 3); }
        showVerseOf(expected[Math.min(expected.length - 1, Math.floor(cursor))]);
      }
      return;
    }
    if (!sr || !target) return;
    const ahead = Math.min(0.9, pace * (now - heardAt) / 1000);
    const goal = Math.min(expected.length, target + ahead);
    if (goal > cursor) cursor += (goal - cursor) * (1 - Math.exp(-dt / 0.22));
  }

  const norm = (w) => w
    .replace(/[ً-ٰٟۖ-ۭـ]/g, '')
    .replace(/[ٱأإآا]/g, '').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ء/g, '')
    .replace(/[^ء-ي]/g, '');

  function sim(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const m = a.length, n = b.length, d = Array.from({ length: n + 1 }, (_, i) => i);
    for (let i = 1; i <= m; i++) {
      let prev = d[0]; d[0] = i;
      for (let k = 1; k <= n; k++) {
        const t = d[k];
        d[k] = Math.min(d[k] + 1, d[k - 1] + 1, prev + (a[i - 1] === b[k - 1] ? 0 : 1));
        prev = t;
      }
    }
    return 1 - d[n] / Math.max(m, n);
  }

  function expectedList() {
    const out = [];
    for (const it of items) {
      if (it.kind === 'basmala') Q.basmala.ar.split(' ').forEach((w, i, l) => out.push({ s: it.s, a: 0, k: -1, n: norm(w), raw: w, fin: i === l.length - 1 ? 2 : 0 }));
      if (it.kind === 'verse') {
        let k = 0, first = out.length;
        for (const w of versesOf(it.s).ar[it.a - 1].split(' ')) {
          if (!w) continue;
          // Un signe d'arrêt isolé marque le mot qui le précède.
          if (PAUSE_ONLY.test(w)) { if (out.length > first) out[out.length - 1].fin = 1; continue; }
          out.push({ s: it.s, a: it.a, k: k++, n: norm(w), raw: w, fin: 0 });
        }
        if (out.length > first) out[out.length - 1].fin = 2;
      }
    }
    return out;
  }
  /** "s:a:k" -> rang du mot dans le suivi de la voix (même ordre que expected). */
  function expectedIndex() {
    const m = new Map();
    expectedList().forEach((e, i) => m.set(`${e.s}:${e.a}:${e.k}`, i));
    return m;
  }

  function buildExpected() {
    expected = expectedList();
    pos = 0; heard = null; target = 0; cursor = 0; pace = 1.2; heardAt = performance.now(); showVerseOf.s = showVerseOf.a = -1;
    glyphIndex = new Map();
    expected.forEach((e, i) => glyphIndex.set(`${e.s}:${e.a}:${e.k}`, i));
  }

  /** Avance à partir de `from` avec les mots entendus ; renvoie la nouvelle position. */
  function advance(from, words) {
    let p = from;
    for (const raw of words) {
      const w = norm(raw);
      if (w.length < 2) continue;
      for (let j = p; j < Math.min(expected.length, p + 7); j++) {
        const s = sim(w, expected[j].n);
        // Le mot attendu passe avec une ressemblance moyenne ; sauter des
        // mots exige une ressemblance forte (« الرجيم » ≠ « الرحيم »).
        if (s >= (j === p ? 0.6 : 0.84)) { p = j + 1; break; }
      }
    }
    return p;
  }

  function followTo(p) {
    const e = expected[Math.max(0, p - 1)];
    if (!e || p === 0) return;
    heard = { s: e.s, a: e.a, k: e.k };
    const now = performance.now();
    if (p > target) {
      // Cadence de récitation, en mots par seconde, lissée.
      const dt = (now - heardAt) / 1000;
      if (target > 0 && dt > 0.05 && dt < 8) pace = Math.min(3, Math.max(0.4, pace * 0.7 + ((p - target) / dt) * 0.3));
      target = p; heardAt = now;
      // La reconnaissance recale l'écoute quand elle s'en écarte de plus de deux mots.
      if (ecoute && Math.abs(ecoute.position - p) > 2 && Math.abs(ecoute.position - p) < 14) ecoute.seek(p, false);
    }
    showVerseOf(e);
  }
  /** Affiche le verset auquel appartient le mot `e` (traduction, référence). */
  function showVerseOf(e) {
    if (!e || (showVerseOf.s === e.s && showVerseOf.a === e.a)) return;
    showVerseOf.s = e.s; showVerseOf.a = e.a;
    const idx = items.findIndex((it) => (e.a === 0 ? it.kind === 'basmala' && it.s === e.s : it.kind === 'verse' && it.s === e.s && it.a === e.a));
    if (idx > 0 && idx !== cur) go(idx);
  }

  function startTracking() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!trackOn || !SR) return false;
    buildExpected();
    sr = new SR();
    sr.lang = 'ar-SA';
    sr.continuous = true;
    sr.interimResults = true;
    let finalWords = 0;
    sr.onresult = (e) => {
      let fin = [], interim = [];
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const words = e.results[i][0].transcript.trim().split(/\s+/);
        if (e.results[i].isFinal) fin = fin.concat(words); else interim = interim.concat(words);
      }
      if (fin.length) { pos = advance(pos, fin); finalWords += fin.length; }
      followTo(advance(pos, interim));
    };
    sr.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        sr = null;
        $('vpos').textContent = 'Suivi de la voix refusé : touche l’écran à chaque verset.';
      }
    };
    sr.onend = () => { if (sr && mode === 'rec') { try { sr.start(); } catch (err) { /* déjà relancé */ } } };
    try { sr.start(); } catch (err) { sr = null; return false; }
    return true;
  }

  function stopTracking() {
    const r = sr; sr = null;
    if (r) { try { r.stop(); } catch (err) { /* déjà arrêté */ } }
  }

  function go(i) {
    const j = Math.max(0, Math.min(items.length - 1, i));
    if (j === cur) return;
    prevIdx = cur; cur = j; switchedAt = performance.now();
    $('vpos').textContent = items[cur].kind === 'verse'
      ? `Verset ${items[cur].a}${items[cur].parts ? ` (partie ${items[cur].part}/${items[cur].parts})` : ''} · ${cur} sur ${items.length - 1}`
      : items[cur].kind === 'basmala' ? 'Basmala' : (pageLike() ? 'Page entière' : 'Couverture');
    $('adv').textContent = cur === items.length - 1 ? 'Fin' : 'Verset ›';
  }

  /* ----------------------------------------------------------- Écran */

  function caption() {
    const d = page <= DAYS ? `Jour ${page}/${DAYS} · ` : '';
    return `Une page par jour avant Ramadan · ${d}Page ${page} · ${rangeLabel(page)} #coran #quran #ramadan #recitation #islam`;
  }

  function setPage(p) {
    page = Math.min(Math.max(p, 1), 604);
    items = buildItems(page);
    cur = 0; prevIdx = 0; switchedAt = performance.now() - 1000;
    layoutCache.clear();
    buildExpected();   // les touchers déplacent le vol même sans suivi de la voix
    if (pageLike() && (!sheet || sheet.p !== page)) loadSheet(page).catch(() => fail('Impossible de charger la page du mushaf.'));
    else prepVol();
    const di = dayIndex();
    const left = Math.round((RAMADAN - today()) / 864e5);
    $('kick').textContent = left > 0 ? `Une page par jour · Ramadan dans ${left} jour${left > 1 ? 's' : ''}` : 'Ramadan Moubarak';
    $('title').textContent = `Page ${page}`;
    $('sub').textContent = rangeLabel(page) + (page === di + 1 ? ' · page du jour' : '');
    const done = store.get('done', {});
    $('strip').innerHTML = Array.from({ length: DAYS }, (_, i) =>
      `<i class="${done[i + 1] ? 'd' : ''}${i + 1 === page ? ' t' : ''}" title="Page ${i + 1}"></i>`).join('');
  }

  /* Bibliothèque de styles : le vol (automatique ou une des 20 trajectoires),
     la page du mushaf, un verset par écran. */
  const VOL_NAMES = ['Spirale d’or', 'Hélice', 'Spirale montante', 'Couloir', 'Virage', 'Vrille', 'Spirale plate', 'Lemniscate', 'Rosace', 'Lissajous',
    'Roulis', 'Montée douce', 'Arcs de Fibonacci', 'Pétales', 'Rasant', 'Vue haute', 'Hélice qui respire', 'Spirale inclinée', 'Torsade', 'Grande spirale',
    'Fil de l’eau', 'Travelling', 'Grand virage', 'Survol', 'Rase-mottes'];
  function renderLib() {
    const cur = mode2;
    const curM = mode2 === 'vol' ? `monde:${volMonde}` : '';
    // Vignette : le vrai tracé de la trajectoire, du trait fin (loin) au trait épais (près).
    const trace = (n) => {
      if (!volMod) return '';
      const P = volMod.pathPreview(n, 72).map(([x, y]) => [(8 + x * 84).toFixed(1), (6 + y * 50.5).toFixed(1)]);
      let out = '';
      for (let k = 0; k < 4; k++) {
        const seg = P.slice(k * 18, k * 18 + 19).map((q) => q.join(',')).join(' ');
        out += `<polyline points="${seg}" fill="none" stroke="#F1D594" stroke-opacity="${0.35 + k * 0.2}" stroke-width="${0.7 + k * 0.5}" stroke-linecap="round" stroke-linejoin="round"/>`;
      }
      const e = P[P.length - 1];
      return `<svg viewBox="0 0 100 62.5" aria-hidden="true">${out}<circle cx="${e[0]}" cy="${e[1]}" r="2.6" fill="#fff"/></svg>`;
    };
    const card = (key, name, sub, cls, n) => `<button type="button" class="card ${cls || ''}" data-style="${key}" aria-pressed="${key === cur || key === curM}"><i>${n ? trace(n) : ''}</i><b>${name}</b><span>${sub}</span></button>`;
    $('libgrid').innerHTML = [
      '<h3>Mondes</h3>',
      ...MONDES.map(([k, nom, sous]) => card(`monde:${k}`, nom, sous, `m m-${k}`)),
      '<h3>Sans la 3D</h3>',
      card('page', 'Page du mushaf', 'La page imprimée, mot à mot', 'p'),
      card('verset', 'Un verset par écran', 'Avec la traduction', 'p'),
    ].join('');
  }

  function applyMode() {

    document.body.classList.toggle('vol', mode2 === 'vol');
    renderLib();
    $('hint').textContent = mode2 === 'vol'
      ? 'Les mots de la page volent en 3D et la caméra avance au rythme de ta voix : tu vois arriver les mots suivants. Avec le suivi de la voix, le vol suit chaque mot ; sans, touche l’écran à chaque fin de verset.'
      : pageLike()
      ? 'La page du mushaf s’affiche telle qu’imprimée. Récite en la lisant ; si tu veux, touche l’écran à chaque fin de verset pour le surligner en or.'
      : 'Un verset par écran, avec sa traduction. Touche l’écran à chaque fin de verset : la vidéo suit ta récitation.';
    $('vline').checked = volLine;
  }

  function show(step) {
    mode = step;
    for (const s of ['ready', 'rec', 'done']) $('s-' + s).hidden = s !== step;
    $('tap').hidden = step !== 'rec';
    document.querySelector('.app').classList.toggle('recording', step === 'rec');
    $('prev').disabled = $('next').disabled = step === 'rec';
  }

  function fail(msg) { const e = $('err'); e.textContent = msg; e.hidden = !msg; }

  /* ---------------------------------------------------- Enregistrement */

  let micWatch = 0;
  const getMic = () => navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
  });
  let mic = null, actx = null, rec = null, chunks = [], wake = null, t0 = 0, clockTimer = 0, lastBlob = null, lastUrl = null;
  let timeline = [], recStart = 0, recMode = 'page', replay = null, rCtx = null;

  const pickMime = () => {
    if (typeof MediaRecorder === 'undefined') return null;
    for (const m of ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']) {
      if (MediaRecorder.isTypeSupported(m)) return m;
    }
    return '';
  };

  async function startRec() {
    fail('');
    const mime = pickMime();
    if (mime === null || !cv.captureStream) return fail('Ce navigateur ne sait pas enregistrer de vidéo. Ouvre la page dans Safari à jour.');
    // Le contexte audio naît dans le geste (avant toute attente) : sur iPad, un
    // contexte créé plus tard reste suspendu et la vidéo partirait muette.
    const Ctx = window.AudioContext || window.webkitAudioContext;
    actx = new Ctx();
    actx.resume().catch(() => {});
    try {
      mic = await getMic();
    } catch (e) {
      if (actx) { actx.close(); actx = null; }
      return fail(e && e.name === 'NotAllowedError'
        ? 'Le micro est refusé. Autorise-le dans Réglages › Safari › Micro, puis réessaie.'
        : 'Aucun micro disponible.');
    }
    if (actx.state !== 'running') await actx.resume().catch(() => {});
    const an = actx.createAnalyser(); an.fftSize = 1024;
    // Le son de la vidéo passe par le contexte audio, pas directement par la
    // piste du micro : si iPad coupe le micro (la reconnaissance vocale le
    // reprend parfois), on en rouvre un et on le rebranche sur la même sortie,
    // sans interrompre l'enregistrement.
    const out = actx.createMediaStreamDestination();
    let src = null;
    const plug = (m) => {
      if (src) { try { src.disconnect(); } catch (err) { /* déjà débranché */ } }
      src = actx.createMediaStreamSource(m);
      src.connect(an); src.connect(out);
      for (const t of m.getAudioTracks()) t.onended = heal;
    };
    let healing = false, healedAt = 0;
    async function heal() {
      // Au plus une reprise toutes les 4 s : on ne se dispute pas le micro.
      if (healing || !rec || rec.state === 'inactive' || performance.now() - healedAt < 4000) return;
      healing = true; healedAt = performance.now();
      try {
        const m = await getMic();
        if (mic) mic.getTracks().forEach((t) => { t.onended = t.onmute = null; t.stop(); });
        mic = m; plug(m);
        if (actx.state !== 'running') await actx.resume().catch(() => {});
      } catch (err) { /* nouvel essai au prochain contrôle */ }
      healing = false;
    }
    plug(mic);
    // Le son d'abord. Un vrai micro n'envoie jamais un silence numérique
    // parfait : si le signal est nul, coupé ou terminé, le micro a été pris. Sur
    // iPad, c'est la reconnaissance vocale qui le prend ; on l'arrête alors pour
    // de bon (le vol suit le rythme de la voix à la place) et on rouvre le micro.
    let mutedFor = 0, deadFor = 0, heardSound = false, frames = 0;
    noise = 1;
    micWatch = setInterval(() => {
      const t = mic && mic.getAudioTracks()[0];
      mutedFor = t && t.muted ? mutedFor + 1 : 0;
      const live = document.visibilityState === 'visible' && actx && actx.state === 'running';
      // Un silence ne compte que s'il a vraiment été mesuré (au moins 10 mesures dans la seconde).
      deadFor = heardSound || !live ? 0 : frames >= 10 ? deadFor + 1 : deadFor; heardSound = false; frames = 0;
      const lost = !t || t.readyState === 'ended' || mutedFor >= 2 || deadFor >= 5;
      if (lost && sr) {
        stopTracking();
        trackOn = false; store.set('reco', false); $('track').checked = false;
        $('vpos').textContent = 'La reconnaissance vocale coupait le micro : elle est arrêtée, le son passe avant. '
          + (ecoute ? 'Je continue à suivre ta voix à l’écoute.' : mode2 === 'vol' ? 'Le vol suit le rythme de ta voix.' : 'Touche l’écran à chaque fin de verset.');
        healedAt = 0;
      }
      if (lost) heal();
      else if (actx && actx.state !== 'running') actx.resume().catch(() => {});
    }, 1000);
    const buf = new Float32Array(an.fftSize);
    const meter = () => {
      if (!actx) { level = 0; return; }
      an.getFloatTimeDomainData(buf);
      let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
      if (s > 0) heardSound = true;
      frames++;
      const tm = performance.now(), k = Math.exp(-Math.min(0.5, (tm - (meter.at || tm - 16)) / 1000) / 0.1); meter.at = tm;
      level = level * k + Math.min(1, Math.sqrt(s / buf.length) * 4) * (1 - k);
      requestAnimationFrame(meter);
    };
    meter();

    const video = cv.captureStream(30);
    const stream = new MediaStream([...video.getVideoTracks(), ...out.stream.getAudioTracks()]);
    const opts = { videoBitsPerSecond: 6_000_000, audioBitsPerSecond: 160_000 };
    if (mime) opts.mimeType = mime;
    rec = new MediaRecorder(stream, opts);
    chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.start(1000);
    timeline = []; recStart = performance.now(); recMode = mode2;
    if (mode2 === 'vol' && vol) vol.reset();
    const tracking = startTracking();
    try { wake = await navigator.wakeLock.request('screen'); } catch (e) { wake = null; }

    setPage(page);
    ecoute = ecouteOn && expected.length ? window.__ECOUTE__.createEcoute(expected, store.get('cadence', 0)) : null;
    silentFor = 0;
    $('vpos').textContent = ecoute ? 'Récite : je suis ta voix. « Verset › » me recale si je m’égare.' : tracking ? 'Suivi de la voix actif : récite, la page suit.' : pageLike() ? 'Touche l’écran à la fin de chaque verset pour le surligner' : 'Couverture : touche pour commencer le premier verset';
    t0 = Date.now();
    clockTimer = setInterval(() => {
      const s = Math.floor((Date.now() - t0) / 1000);
      $('clock').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }, 250);
    $('clock').textContent = '0:00';
    show('rec');
  }

  async function stopRec() {
    if (!rec) return;
    clearInterval(clockTimer);
    stopTracking();
    if (ecoute && ecoute.appris >= 3) store.set('cadence', Math.round(ecoute.cadence * 100) / 100);
    ecoute = null;
    const done = new Promise((res) => { rec.onstop = res; });
    rec.stop();
    await done;
    const type = (rec.mimeType || 'video/mp4').split(';')[0];
    lastBlob = new Blob(chunks, { type });
    rec = null;
    clearInterval(micWatch);
    if (mic) { mic.getTracks().forEach((t) => { t.onended = t.onmute = null; t.stop(); }); mic = null; }
    if (actx) { actx.close(); actx = null; }
    if (wake) { wake.release().catch(() => {}); wake = null; }
    if (lastUrl) URL.revokeObjectURL(lastUrl);
    lastUrl = URL.createObjectURL(lastBlob);
    $('vid').src = lastUrl;
    $('cap').value = caption();
    status('');
    $('send').disabled = false;
    show('done');
    atelierOpen();
  }

  const selBlob = () => (curGen() || { blob: lastBlob }).blob;
  const selUrl = () => (curGen() || { url: lastUrl }).url;
  const ext = () => (selBlob().type.includes('webm') ? 'webm' : 'mp4');
  const fileName = () => `page-${String(page).padStart(3, '0')}${gKey() === origKey ? '' : '-' + gKey().replace('monde:', '').replace('|nat', '').replace('|', '-')}-${new Date().toISOString().slice(0, 10)}.${ext()}`;

  function status(msg, kind) { const s = $('status'); s.textContent = msg; s.className = 'status' + (kind ? ' ' + kind : ''); }

  function markDone() {
    const d = store.get('done', {}); d[page] = true; store.set('done', d);
    setPage(page);
  }

  /* ------------------------------------------------- Version relief 3D */

  const newCtx = () => { const Ctx = window.AudioContext || window.webkitAudioContext; const c = new Ctx(); c.resume().catch(() => {}); return c; };
  let RL = { meta: [], d: new Float32Array(0) };

  /** Bandeau de sourate, dessiné à part : il reste une image dans la scène. */
  function headerCanvas(n, pitch) {
    const hh = Math.round(pitch * 0.72), c = layer(W - 140, hh), x = c.getContext('2d');
    x.fillStyle = '#16120B'; x.fillRect(0, 0, c.width, hh);
    x.strokeStyle = C.gold; x.lineWidth = 3; x.strokeRect(2, 2, c.width - 4, hh - 4);
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.direction = 'ltr'; x.fillStyle = C.gold;
    x.font = `${Math.round(pitch * 1.25)}px QPC_SURAHS`;
    x.fillText(pad3(n), c.width / 2, hh / 2 + 4);
    return c;
  }

  /** La mise en page de drawPage(), mot par mot, pour la scène en relief. */
  function reliefLayout() {
    const { size, lines, special } = sheet;
    const top = 400, bottom = 1590, X1 = W - 70, BOXW = 940;
    const pitch = special ? Math.min(118, (bottom - top) / lines.length) : (bottom - top) / 15;
    let y = special ? (top + bottom) / 2 - (pitch * lines.length) / 2 + pitch / 2 : top + pitch / 2;
    const hiNs = {};
    for (const e of expected) if (e.a) hiNs[e.s + ':' + e.a] = e.k + 1;
    const itemOf = (s, a) => items.findIndex((it) => it.kind === 'verse' && it.s === s && it.a === a);
    const nB = Q.basmala.ar.split(' ').length;
    const words = [], basmalas = [], headers = [], meta = [], bMeta = [];
    let nextSurah = 0;
    for (const l of lines) {
      if (l.h) {
        nextSurah = l.h;
        headers.push({ canvas: headerCanvas(l.h, pitch), y, h: Math.round(pitch * 0.72) });
      } else if (l.b) {
        basmalas.push({ t: l.b, cx: W / 2, y, size: Math.round(size * 0.9) });
        const sN = nextSurah;
        bMeta.push({ item: items.findIndex((it) => it.kind === 'basmala' && it.s === sN), j0: expected.findIndex((e) => e.s === sN && e.a === 0), n: nB });
      } else {
        const n = l.w.length;
        const gap = special ? size * 0.3 : n > 1 ? (BOXW - l.sum) / (n - 1) : 0;
        let x = special ? W / 2 + (l.sum + gap * (n - 1)) / 2 : X1;
        if (!special && n === 1) x = W / 2 + l.sum / 2;
        for (let i = 0; i < n; i++) {
          const [glyph, s, a] = l.w[i];
          words.push({ t: glyph, xr: x, y, size });
          meta.push({ item: itemOf(s, a), wi: glyphIndex.get(`${s}:${a}:${Math.min(l.ks[i], (hiNs[s + ':' + a] || 1) - 1)}`) });
          x -= l.widths[i] + gap;
        }
      }
      y += pitch;
    }
    RL = { meta: meta.concat(bMeta), d: new Float32Array(meta.length + bMeta.length) };
    return {
      words, basmalas, headers, frame: { top, bottom },
      pageFont: `${MUSHAF}/fonts/p${pad3(sheet.p)}.woff2`, bsmlFont: `${MUSHAF}/fonts/bsml.ttf`,
    };
  }

  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  /** Avancée de chaque mot (0 à 1) pour une ligne de la chronologie. */
  function reliefProgress(row) {
    const c = row[1], cu = row[2], sw = row[3];
    for (let j = 0; j < RL.meta.length; j++) {
      const m = RL.meta[j];
      const byItem = m.item >= 0 && m.item <= c ? 1 : 0;
      if (m.j0 !== undefined) RL.d[j] = sw && m.j0 >= 0 ? clamp01((cu - m.j0) / m.n) : byItem;
      else RL.d[j] = sw && m.wi !== undefined ? clamp01(cu - m.wi) : byItem;
    }
  }

  function drawWith(ctx, fn) { const prev = g; g = ctx; g.save(); try { fn(); } finally { g.restore(); g = prev; } }

  function replayFrame(now) {
    const R = replay;
    const t = Math.max(0, R.ctx.currentTime - R.startAt);
    while (R.i + 1 < timeline.length && timeline[R.i + 1][0] <= t) R.i++;
    const row = timeline[R.i];
    cur = row[1]; cursor = row[2];
    reliefProgress(row);
    R.an.getByteTimeDomainData(R.buf);
    let q = 0; for (let i = 0; i < R.buf.length; i++) { const v = (R.buf[i] - 128) / 128; q += v * v; }
    level = level * 0.85 + Math.min(1, Math.sqrt(q / R.buf.length) * 4) * 0.15;
    const it = items[cur] || {};
    relief.render(now, {
      d: RL.d, level,
      drawTop: (ctx) => drawWith(ctx, () => {
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillStyle = C.gold; g.font = `30px ${UI}`;
        g.fillText(page <= DAYS ? `Une page par jour avant Ramadan · Jour ${page}` : 'Une page par jour', W / 2, 110);
        drawTranslation(it);
      }),
      drawBottom: (ctx) => drawWith(ctx, () => { g.translate(0, -1600); drawFooter(it); }),
    });
    const p = clamp01(t / R.dur);
    if (now - R.shown > 400) { R.shown = now; $('rbar').style.width = `${(p * 100).toFixed(1)}%`; $('rmsg').textContent = `La version relief se fabrique en rejouant ta récitation : ${Math.round(p * 100)} %.`; }
  }

  function stopReplay() {
    if (!replay) return;
    replay.aborted = true;
    try { replay.src.stop(); } catch (e) { /* déjà arrêté */ }
  }

  /* ------------------------------------------------------------ Atelier */
  /* Après l'enregistrement, la récitation (le son et sa chronologie) est la
     base fixe. Le visuel et le traitement de la voix se choisissent ensuite :
     chaque combinaison se génère en rejouant la récitation, et reste gardée
     pour comparer. */

  const VOIX = [['nat', 'Naturelle'], ['clarte', 'Clarté'], ['chaleur', 'Chaleur'], ['studio', 'Studio'], ['mosquee', 'Mosquée']];
  const REGL = {
    clarte: { hp: 95, eq: [['peaking', 3200, 4, 0.9], ['highshelf', 8000, 2]], wet: 0 },
    chaleur: { hp: 70, eq: [['lowshelf', 220, 4], ['peaking', 2800, 1.5, 1], ['highshelf', 7500, -2]], wet: 0 },
    studio: { hp: 85, eq: [['peaking', 260, -2, 1], ['peaking', 3500, 3, 0.9]], wet: 0.13, rt: 1.1 },
    mosquee: { hp: 90, eq: [['peaking', 3000, 2, 0.9]], wet: 0.34, rt: 3.4 },
  };
  let gStyle = 'page', gVoix = 'nat', origKey = 'page|nat', gens = new Map(), audioBuf = null, audioPeak = 0.3, preview = null, busy = false;
  const gKey = () => `${gStyle}|${gVoix}`;
  const curGen = () => (gKey() === origKey ? { blob: lastBlob, url: lastUrl } : gens.get(gKey()));
  const styleName = (k) => (k === 'page' ? 'Page du mushaf' : k === 'verset' ? 'Un verset par écran' : (MONDES.find((m) => `monde:${m[0]}` === k) || [0, k])[1]);

  function atelierOpen() {
    for (const v of gens.values()) URL.revokeObjectURL(v.url);
    gens = new Map(); audioBuf = null;
    const orig = recMode === 'vol' ? `monde:${volMonde}` : mode2;
    origKey = `${orig}|nat`; gStyle = orig; gVoix = 'nat';
    $('rbox').hidden = true;
    showSel();
  }

  function showSel() {
    const styles = ['page', ...MONDES.map((m) => `monde:${m[0]}`)];
    const o = origKey.split('|')[0];
    if (!styles.includes(o)) styles.unshift(o);
    const has = (k) => k === origKey || gens.has(k);
    $('gstyle').innerHTML = styles.map((k) => `<button type="button" class="chip${has(`${k}|${gVoix}`) ? ' has' : ''}" data-k="${k}" aria-pressed="${k === gStyle}">${styleName(k)}</button>`).join('');
    $('gvoix').innerHTML = VOIX.map(([k, n]) => `<button type="button" class="chip${has(`${gStyle}|${k}`) ? ' has' : ''}" data-k="${k}" aria-pressed="${k === gVoix}">${n}</button>`).join('');
    const v = curGen();
    $('vid').hidden = !v || busy;
    if (v && !busy && $('vid').getAttribute('src') !== v.url) $('vid').src = v.url;
    $('ggo').hidden = Boolean(v) || busy;
    $('gecoute').disabled = busy;
    $('share').disabled = $('send').disabled = !v || busy;
    const dur = timeline.length ? Math.round(timeline[timeline.length - 1][0]) : 0;
    $('gnote').textContent = busy ? '' : v
      ? (gKey() === origKey ? 'Vidéo d’origine. Choisis un autre style ou une autre voix pour en générer une nouvelle : ta récitation ne change pas.' : 'Vidéo générée et gardée. Le point vert marque les versions déjà prêtes.')
      : `« ${styleName(gStyle)} » avec la voix « ${VOIX.find((x) => x[0] === gVoix)[1]} » n’est pas encore générée. Cela prend la durée de ta récitation${dur ? `, environ ${dur < 90 ? dur + ' s' : Math.round(dur / 60) + ' min'}` : ''}.`;
  }

  async function getAudio(ctx) {
    if (!audioBuf) {
      audioBuf = await ctx.decodeAudioData(await lastBlob.arrayBuffer());
      const d = audioBuf.getChannelData(0); let p = 0;
      for (let i = 0; i < d.length; i += 4) { const a = Math.abs(d[i]); if (a > p) p = a; }
      audioPeak = Math.max(0.02, p);
    }
    return audioBuf;
  }

  /** Réponse d'une salle, fabriquée : un bruit qui s'éteint, adouci dans l'aigu. */
  function impulse(ctx, dur) {
    const n = Math.floor(ctx.sampleRate * dur), b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c); let lp = 0;
      for (let i = 0; i < n; i++) { const x = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.6); lp += (x - lp) * 0.32; d[i] = lp; }
    }
    return b;
  }

  /** Branche le filtre de voix choisi après `src` ; renvoie le dernier nœud. */
  function voiceChain(ctx, k, src) {
    const P = REGL[k];
    if (!P) return src;
    let n = src;
    const link = (m) => { n.connect(m); n = m; };
    const bq = (type, f, gain, q) => { const m = ctx.createBiquadFilter(); m.type = type; m.frequency.value = f; if (gain != null) m.gain.value = gain; if (q) m.Q.value = q; return m; };
    const pre = ctx.createGain(); pre.gain.value = Math.min(5, 0.5 / audioPeak); link(pre);   // même niveau quel que soit le micro
    link(bq('highpass', P.hp));
    for (const e of P.eq) link(bq(...e));
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20; comp.knee.value = 12; comp.ratio.value = 3; comp.attack.value = 0.008; comp.release.value = 0.22;
    link(comp);
    const out = ctx.createGain(); out.gain.value = 1.25;
    n.connect(out);
    if (P.wet) {
      const rv = ctx.createConvolver(); rv.buffer = impulse(ctx, P.rt);
      const w = ctx.createGain(); w.gain.value = P.wet;
      n.connect(rv); rv.connect(w); w.connect(out);
    }
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.1;
    out.connect(lim);
    return lim;
  }

  function stopPreview() {
    const p = preview; preview = null;
    if (p) { try { p.src.stop(); } catch (e) { /* déjà arrêté */ } p.ctx.close().catch(() => {}); }
    $('gecoute').textContent = 'Écouter la voix';
  }
  /** Douze secondes de la récitation avec le filtre choisi, à partir des premiers mots. */
  async function startPreview() {
    stopPreview();
    const ctx = newCtx();
    const me = preview = { ctx, src: null };
    $('gecoute').textContent = 'Arrêter l’écoute';
    $('vid').pause();
    try {
      const buf = await getAudio(ctx);
      if (preview !== me) return;
      const d = buf.getChannelData(0); let i0 = 0;
      while (i0 < d.length && Math.abs(d[i0]) < audioPeak * 0.25) i0 += 64;
      const src = ctx.createBufferSource(); src.buffer = buf; me.src = src;
      voiceChain(ctx, gVoix, src).connect(ctx.destination);
      src.onended = () => { if (preview === me) stopPreview(); };
      src.start(0, Math.max(0, i0 / buf.sampleRate - 0.3), 12);
    } catch (e) { console.warn(e); if (preview === me) stopPreview(); status('La voix ne peut pas être lue sur cet appareil.', 'ko'); }
  }

  function genFrame(now) {
    const R = replay;
    const t = Math.max(0, R.ctx.currentTime - R.startAt);
    while (R.i + 1 < timeline.length && timeline[R.i + 1][0] <= t) R.i++;
    const row = timeline[R.i];
    if (row[1] !== cur) go(row[1]);
    cursor = row[2]; R.sweep = row[3];
    if (R.segs) {
      // Récitation enregistrée sans suivi de la voix : on avance d'un toucher au suivant.
      const sg = R.segs.find((x) => t < x.t1) || R.segs[R.segs.length - 1];
      cursor = sg.j0 + (sg.j1 - sg.j0) * clamp01((t - sg.t0) / Math.max(0.2, sg.t1 - sg.t0));
    }
    const e = row[3] || R.segs ? expected[Math.min(expected.length - 1, Math.floor(cursor))] : null;
    heard = e ? { s: e.s, a: e.a, k: e.k } : null;
    R.an.getByteTimeDomainData(R.buf);
    let q = 0; for (let i = 0; i < R.buf.length; i++) { const v = (R.buf[i] - 128) / 128; q += v * v; }
    level = level * 0.85 + Math.min(1, Math.sqrt(q / R.buf.length) * 4) * 0.15;
    draw(now);
    const p = clamp01(t / R.dur);
    if (now - R.shown > 400) { R.shown = now; $('rbar').style.width = `${(p * 100).toFixed(1)}%`; $('rmsg').textContent = `${R.label} : ${Math.round(p * 100)} %. Garde l’écran allumé.`; }
  }

  /** Génère la vidéo du style et de la voix choisis, en rejouant la récitation. */
  async function generate() {
    if (busy || !lastBlob || timeline.length < 5) return;
    const ctx = newCtx();          // dans le geste : iPad n'autorise le son qu'à partir d'un toucher
    stopPreview(); $('vid').pause();
    const key = gKey(), style = gStyle, voix = gVoix;
    const keep = { mode2, volMonde, cur };
    busy = true; showSel();
    $('s-done').classList.add('gen');   // la fiche se replie : on regarde la vidéo se faire
    $('rbox').hidden = false; $('rbar').style.width = '0'; $('rmsg').textContent = 'Préparation…';
    let lock = null, blob = null, aborted = false;
    try {
      const buf = await getAudio(ctx);
      if (style.startsWith('monde:')) { volMonde = style.slice(6); mode2 = 'vol'; } else mode2 = style;
      applyMode();
      if (mode2 === 'vol') { await prepVol(); if (!vol || !vol.ready) throw new Error('vol'); vol.reset(); }
      if (mode !== 'done') throw new Error('abandon');
      const src = ctx.createBufferSource(); src.buffer = buf;
      const an = ctx.createAnalyser(); an.fftSize = 1024;
      const dest = ctx.createMediaStreamDestination();
      const out = voiceChain(ctx, voix, src);
      out.connect(dest); out.connect(ctx.destination); src.connect(an);
      const mime = pickMime();
      const opts = { videoBitsPerSecond: 6_000_000, audioBitsPerSecond: 160_000 };
      if (mime) opts.mimeType = mime;
      const r = new MediaRecorder(new MediaStream([...cv.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]), opts);
      const ch = [];
      r.ondataavailable = (e) => { if (e.data && e.data.size) ch.push(e.data); };
      if (ctx.state !== 'running') await ctx.resume().catch(() => {});
      if (ctx.state !== 'running') throw new Error('son');
      try { lock = await navigator.wakeLock.request('screen'); } catch (e) { lock = null; }
      cur = 0; prevIdx = 0; cursor = 0; heard = null;
      replay = { gen: true, ctx, src, an, buf: new Uint8Array(1024), i: 0, dur: buf.duration, startAt: ctx.currentTime + 0.3, shown: 0, aborted: false, sweep: 0, label: `« ${styleName(style)} » se génère` };
      if (mode2 === 'vol' && !timeline.some((x) => x[3])) {
        const first = (c) => { const it = items[c]; if (!it || it.kind === 'cover') return 0; const j = expected.findIndex((x) => (it.kind === 'basmala' ? x.a === 0 && x.s === it.s : x.s === it.s && x.a === it.a)); return j < 0 ? 0 : j; };
        const segs = []; let c0 = timeline[0][1], t0s = 0;
        for (const x of timeline) if (x[1] !== c0) { segs.push({ t0: t0s, t1: x[0], j0: first(c0), j1: first(x[1]) }); c0 = x[1]; t0s = x[0]; }
        segs.push({ t0: t0s, t1: buf.duration, j0: first(c0), j1: c0 + 1 < items.length ? first(c0 + 1) : expected.length });
        replay.segs = segs;
      }
      // Quelques images d'avance, pour que la vidéo s'ouvre sur la scène et non sur un fondu.
      replay.startAt = ctx.currentTime + 3600;
      await new Promise((res) => setTimeout(res, 700));
      replay.startAt = ctx.currentTime + 0.12;
      r.start(1000);
      src.start(replay.startAt);
      await new Promise((res) => { src.onended = res; });
      await new Promise((res) => setTimeout(res, voix === 'mosquee' ? 1500 : 300));   // la fin de la réverbération
      const R = replay; replay = null; aborted = R.aborted;
      const stopped = new Promise((res) => { r.onstop = res; });
      r.stop(); await stopped;
      if (!aborted) blob = new Blob(ch, { type: (r.mimeType || 'video/mp4').split(';')[0] });
    } catch (e) {
      console.warn('génération', e);
      replay = null;
      status(e && e.message === 'son' ? 'Le son n’a pas pu démarrer : touche « Générer » à nouveau.' : 'Cette vidéo n’a pas pu être générée sur cet appareil.', 'ko');
    }
    ctx.close().catch(() => {});
    if (lock) lock.release().catch(() => {});
    // On revient à l'affichage de lecture choisi avant.
    mode2 = keep.mode2; volMonde = keep.volMonde; volKey = '';
    applyMode(); if (mode2 === 'vol') prepVol();
    busy = false; $('rbox').hidden = true; $('s-done').classList.remove('gen');
    if (blob) { gens.set(key, { blob, url: URL.createObjectURL(blob) }); status(''); }
    if (mode === 'done') showSel();
  }

  /* -------------------------------------------------------------- Envoi */

  let blobClient = null;
  async function send() {
    if (!lastBlob) return;
    const code = store.get('code', '');
    if (!code) { status('Entre d’abord ton code d’accès dans Réglages d’envoi.', 'ko'); openDlg(); return; }
    $('send').disabled = true;
    try {
      status('Préparation…');
      if (!blobClient) blobClient = await import(window.__BLOB_CLIENT__);
      const blob = await blobClient.upload(`jour/${fileName()}`, selBlob(), {
        access: 'public',
        handleUploadUrl: '/api/jour/upload',
        clientPayload: code,
        contentType: selBlob().type,
        multipart: selBlob().size > 20 * 1024 * 1024,
        onUploadProgress: (e) => status(`Envoi de la vidéo… ${Math.round(e.percentage)} %`),
      });
      status('Programmation dans Metricool…');
      const r = await fetch('/api/jour/envoyer', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, url: blob.url, text: $('cap').value }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
      const at = j.when && j.when.dateTime ? j.when.dateTime.slice(11, 16) : '';
      status(`C’est parti : publication programmée${at ? ' à ' + at : ''} sur ${(j.networks || []).join(', ')}.`, 'ok');
      markDone();
    } catch (e) {
      const m = e && e.message ? e.message : String(e);
      status(/code/i.test(m) ? 'Code d’accès incorrect.' : m, 'ko');
      $('send').disabled = false;
    }
  }

  async function share() {
    if (!lastBlob) return;
    const file = new File([selBlob()], fileName(), { type: selBlob().type });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text: $('cap').value });
        markDone();
        return;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
    const a = document.createElement('a');
    a.href = selUrl(); a.download = file.name;
    document.body.appendChild(a); a.click(); a.remove();
    markDone();
  }

  /* ----------------------------------------------------------- Réglages */

  function openDlg() {
    $('code').value = store.get('code', '');
    $('trad').checked = showFr;
    $('track').checked = trackOn; $('ecoute').checked = ecouteOn;
    fetch('/api/jour/envoyer').then((r) => r.json()).then((j) => {
      $('cfg').textContent = j.configured
        ? `Metricool est relié. Réseaux : ${j.networks.join(', ')}.`
        : 'Metricool n’est pas encore relié sur le serveur. En attendant, utilise « Partager ou enregistrer ».';
    }).catch(() => { $('cfg').textContent = 'Serveur injoignable : l’envoi direct est indisponible.'; });
    $('dlg').showModal();
  }

  /* -------------------------------------------------------- Événements */

  $('go').addEventListener('click', startRec);
  $('stop').addEventListener('click', stopRec);
  const manual = (d) => { heard = null; go(cur + d); syncPos(); };
  $('adv').addEventListener('click', () => manual(1));
  $('back').addEventListener('click', () => manual(-1));
  $('tap').addEventListener('pointerdown', (e) => { e.preventDefault(); manual(1); });
  $('prev').addEventListener('click', () => { volAlea = tirage(); setPage(page - 1); });
  $('next').addEventListener('click', () => { volAlea = tirage(); setPage(page + 1); });
  $('send').addEventListener('click', send);
  $('share').addEventListener('click', share);
  $('redo').addEventListener('click', () => { stopReplay(); stopPreview(); volAlea = tirage(); setPage(page); show('ready'); });
  $('ggo').addEventListener('click', generate);
  $('gstop').addEventListener('click', stopReplay);
  $('gecoute').addEventListener('click', () => (preview ? stopPreview() : startPreview()));
  $('gstyle').addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b && !busy) { gStyle = b.dataset.k; showSel(); } });
  $('gvoix').addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b && !busy) { gVoix = b.dataset.k; showSel(); if (preview) startPreview(); } });
  $('opts').addEventListener('click', openDlg);
  $('track').checked = trackOn;
  $('track').addEventListener('change', () => { trackOn = $('track').checked; store.set('reco', trackOn); });
  $('ecoute').checked = ecouteOn;
  $('ecoute').addEventListener('change', () => { ecouteOn = $('ecoute').checked; store.set('ecoute', ecouteOn); });
  if (!(window.SpeechRecognition || window.webkitSpeechRecognition)) {
    $('track').disabled = true; $('track').checked = false; trackOn = false;
    $('trackl').lastChild.textContent = ' Reconnaissance vocale indisponible sur ce navigateur';
  }
  $('styles').addEventListener('click', () => {
    renderLib(); $('lib').showModal();
    // Les tracés des trajectoires arrivent avec le module 3D.
    if (!volMod) ensureVol().then(() => { if ($('lib').open) renderLib(); }).catch(() => {});
  });
  $('libx').addEventListener('click', () => $('lib').close());
  $('lib').addEventListener('click', (e) => { if (e.target === $('lib')) $('lib').close(); });
  $('libgrid').addEventListener('click', (e) => {
    const b = e.target.closest('[data-style]');
    if (!b) return;
    const [m, v] = b.dataset.style.split(':');
    if (m === 'monde') {
      volMonde = v; store.set('monde', v); mode2 = 'vol'; store.set('style', 'vol');
      applyMode(); setPage(page); prepVol();
      $('lib').close();
      return;
    }
    mode2 = m; store.set('style', mode2);
    if (m === 'vol') { volVar = Number(v) || 0; store.set('volVar', volVar); }
    applyMode(); setPage(page); prepVol();
    $('lib').close();
  });
  $('vline').addEventListener('change', () => { volLine = $('vline').checked; store.set('volLine', volLine); });

  $('dlgform').addEventListener('submit', () => {
    if ($('dlg').returnValue === 'cancel') return;
  });
  $('dlg').addEventListener('close', () => {
    if ($('dlg').returnValue !== 'ok') return;
    store.set('code', $('code').value.trim());
    showFr = $('trad').checked; store.set('trad', showFr);
    layoutCache.clear();
  });
  document.addEventListener('keydown', (e) => {
    if (mode !== 'rec' || e.target.closest('textarea,input')) return;
    if (e.key === ' ' || e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); manual(1); }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); manual(-1); }
  });

  /* ---------------------------------------------------------- Démarrage */

  (async () => {
    try {
      const r = await fetch(window.__QURAN_URL__);
      Q = await r.json();
      await Promise.all([
        document.fonts.load(`80px ${AR}`, 'بسم'),
        document.fonts.load(`40px ${FR}`, 'Au nom'),
        document.fonts.load(`italic 40px ${FR}`, 'Au nom'),
        document.fonts.load(`30px ${UI}`, 'Page'),
      ]).catch(() => {});
      applyMode();
      setPage(page);
      show('ready');
      // Sans Metricool relié, « Partager » devient le geste principal.
      fetch('/api/jour/envoyer').then((r) => r.json()).then((c) => {
        if (c.configured) return;
        $('send').hidden = true;
        $('share').className = 'big';
        $('share').textContent = 'Partager la vidéo';
      }).catch(() => {});
      requestAnimationFrame(loop);
    } catch (e) {
      fail('Impossible de charger le Coran. Vérifie la connexion puis recharge la page.');
    }
  })();
})();
