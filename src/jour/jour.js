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
  let mode2 = store.get('mode', 'page');   // page : la vraie page du mushaf ; verset : un verset par écran
  let sheet = null;             // mise en page QPC de la page courante

  const cv = $('cv');
  const g = cv.getContext('2d');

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
      if (words.length <= LONG || mode2 === 'page') out.push({ kind: 'verse', s, a, ar: v.ar[a - 1], fr: v.fr[a - 1] });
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
    const lines = data.l.map((l) => {
      if (!l.w) return l;
      const widths = l.w.map((w) => g.measureText(w[0]).width);
      return { w: l.w, widths, sum: widths.reduce((a, b) => a + b, 0) };
    });
    sheet = { p, name, size, lines, special };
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
    const { name, size, lines, special } = sheet;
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
          g.fillStyle = s === hiS && a === hiA ? C.gold : C.ink;
          g.fillText(glyph, x, y);
          x -= l.widths[i] + gap;
        }
      }
      y += pitch;
    }
  }

  function draw(now) {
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
    g.fillText(day <= DAYS ? `Une page par jour avant Ramadan · Jour ${day}` : 'Une page par jour', W / 2, 150);
    if (it.kind !== 'cover' && mode2 !== 'page') {
      g.direction = 'rtl';
      g.fillStyle = C.ink; g.font = `64px ${AR}`;
      g.fillText(`سورة ${surah(it.s).ar}`, W / 2, 250);
      g.direction = 'ltr';
    }
    g.fillStyle = 'rgba(201,162,92,.45)'; g.fillRect(W / 2 - 140, 330, 280, 2);

    if (mode2 === 'page') {
      g.textAlign = 'center'; g.fillStyle = C.ink; g.font = `44px ${FR}`;
      g.fillText(`Page ${page}`, W / 2, 250);
      drawPage();
    } else {
    const t = Math.min(1, (now - switchedAt) / 380);
    if (t < 1 && items[prevIdx] && prevIdx !== cur) drawCard(items[prevIdx], 1 - t);
    drawCard(it, t);
    }

    // Pied : référence, avancée dans la page, signature.
    g.textAlign = 'center';
    g.fillStyle = C.sub; g.font = `30px ${UI}`;
    const ref = it.kind === 'verse' ? `${frName(it.s)} · verset ${it.a}${it.parts ? ` (${it.part}/${it.parts})` : ''} · page ${page}` : `Page ${page} du mushaf`;
    g.fillText(ref, W / 2, 1690);
    const n = items.length - 1, x0 = 190, bw = W - 380;
    g.fillStyle = 'rgba(240,235,223,.12)'; g.fillRect(x0, 1740, bw, 4);
    g.fillStyle = C.gold; g.fillRect(x0, 1740, bw * (n ? cur / n : 0), 4);
    g.fillStyle = 'rgba(240,235,223,.55)'; g.font = `28px ${UI}`;
    g.fillText(HANDLE, W / 2, 1830);
  }

  function loop(now) { draw(now); requestAnimationFrame(loop); }

  function go(i) {
    const j = Math.max(0, Math.min(items.length - 1, i));
    if (j === cur) return;
    prevIdx = cur; cur = j; switchedAt = performance.now();
    $('vpos').textContent = items[cur].kind === 'verse'
      ? `Verset ${items[cur].a}${items[cur].parts ? ` (partie ${items[cur].part}/${items[cur].parts})` : ''} · ${cur} sur ${items.length - 1}`
      : items[cur].kind === 'basmala' ? 'Basmala' : (mode2 === 'page' ? 'Page entière' : 'Couverture');
    $('adv').textContent = cur === items.length - 1 ? 'Dernier verset' : 'Verset suivant';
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
    if (mode2 === 'page' && (!sheet || sheet.p !== page)) loadSheet(page).catch(() => fail('Impossible de charger la page du mushaf.'));
    const di = dayIndex();
    const left = Math.round((RAMADAN - today()) / 864e5);
    $('kick').textContent = left > 0 ? `Une page par jour · Ramadan dans ${left} jour${left > 1 ? 's' : ''}` : 'Ramadan Moubarak';
    $('title').textContent = `Page ${page}`;
    $('sub').textContent = rangeLabel(page) + (page === di + 1 ? ' · page du jour' : '');
    const done = store.get('done', {});
    $('strip').innerHTML = Array.from({ length: DAYS }, (_, i) =>
      `<i class="${done[i + 1] ? 'd' : ''}${i + 1 === page ? ' t' : ''}" title="Page ${i + 1}"></i>`).join('');
  }

  function applyMode() {
    for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode2));
    $('hint').textContent = mode2 === 'page'
      ? 'La page du mushaf s’affiche telle qu’imprimée. Récite en la lisant ; si tu veux, touche l’écran à chaque fin de verset pour le surligner en or.'
      : 'Un verset par écran, avec sa traduction. Touche l’écran à chaque fin de verset : la vidéo suit ta récitation.';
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

  let mic = null, actx = null, rec = null, chunks = [], wake = null, t0 = 0, clockTimer = 0, lastBlob = null, lastUrl = null;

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
    try {
      mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
      });
    } catch (e) {
      return fail(e && e.name === 'NotAllowedError'
        ? 'Le micro est refusé. Autorise-le dans Réglages › Safari › Micro, puis réessaie.'
        : 'Aucun micro disponible.');
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    actx = new Ctx();
    const an = actx.createAnalyser(); an.fftSize = 1024;
    actx.createMediaStreamSource(mic).connect(an);
    const buf = new Uint8Array(an.fftSize);
    const meter = () => {
      if (!actx) { level = 0; return; }
      an.getByteTimeDomainData(buf);
      let s = 0; for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; s += v * v; }
      level = level * 0.85 + Math.min(1, Math.sqrt(s / buf.length) * 4) * 0.15;
      requestAnimationFrame(meter);
    };
    meter();

    const video = cv.captureStream(30);
    const stream = new MediaStream([...video.getVideoTracks(), ...mic.getAudioTracks()]);
    const opts = { videoBitsPerSecond: 6_000_000, audioBitsPerSecond: 160_000 };
    if (mime) opts.mimeType = mime;
    rec = new MediaRecorder(stream, opts);
    chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.start(1000);
    try { wake = await navigator.wakeLock.request('screen'); } catch (e) { wake = null; }

    setPage(page);
    $('vpos').textContent = mode2 === 'page' ? 'Touche l’écran à la fin de chaque verset pour le surligner' : 'Couverture : touche pour commencer le premier verset';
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
    const done = new Promise((res) => { rec.onstop = res; });
    rec.stop();
    await done;
    const type = (rec.mimeType || 'video/mp4').split(';')[0];
    lastBlob = new Blob(chunks, { type });
    rec = null;
    mic.getTracks().forEach((t) => t.stop()); mic = null;
    if (actx) { actx.close(); actx = null; }
    if (wake) { wake.release().catch(() => {}); wake = null; }
    if (lastUrl) URL.revokeObjectURL(lastUrl);
    lastUrl = URL.createObjectURL(lastBlob);
    $('vid').src = lastUrl;
    $('cap').value = caption();
    status('');
    $('send').disabled = false;
    show('done');
  }

  const ext = () => (lastBlob.type.includes('webm') ? 'webm' : 'mp4');
  const fileName = () => `page-${String(page).padStart(3, '0')}-${new Date().toISOString().slice(0, 10)}.${ext()}`;

  function status(msg, kind) { const s = $('status'); s.textContent = msg; s.className = 'status' + (kind ? ' ' + kind : ''); }

  function markDone() {
    const d = store.get('done', {}); d[page] = true; store.set('done', d);
    setPage(page);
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
      const blob = await blobClient.upload(`jour/${fileName()}`, lastBlob, {
        access: 'public',
        handleUploadUrl: '/api/jour/upload',
        clientPayload: code,
        contentType: lastBlob.type,
        multipart: lastBlob.size > 20 * 1024 * 1024,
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
    const file = new File([lastBlob], fileName(), { type: lastBlob.type });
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
    a.href = lastUrl; a.download = file.name;
    document.body.appendChild(a); a.click(); a.remove();
    markDone();
  }

  /* ----------------------------------------------------------- Réglages */

  function openDlg() {
    $('code').value = store.get('code', '');
    $('trad').checked = showFr;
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
  $('adv').addEventListener('click', () => go(cur + 1));
  $('back').addEventListener('click', () => go(cur - 1));
  $('tap').addEventListener('pointerdown', (e) => { e.preventDefault(); go(cur + 1); });
  $('prev').addEventListener('click', () => setPage(page - 1));
  $('next').addEventListener('click', () => setPage(page + 1));
  $('send').addEventListener('click', send);
  $('share').addEventListener('click', share);
  $('redo').addEventListener('click', () => { setPage(page); show('ready'); });
  $('opts').addEventListener('click', openDlg);
  for (const b of document.querySelectorAll('[data-mode]')) {
    b.addEventListener('click', () => {
      mode2 = b.dataset.mode; store.set('mode', mode2);
      applyMode(); setPage(page);
    });
  }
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
    if (e.key === ' ' || e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); go(cur + 1); }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); go(cur - 1); }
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
