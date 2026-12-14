/* Une page par jour — version « relief » pour les réseaux.

   Les mots de la page sont de la matière : chaque mot est extrudé à partir
   des contours vectoriels de la police du mushaf (QPC V1, Complexe du Roi
   Fahd), avec un biseau, et éclairé par des lumières qui rasent la page.
   Le mot récité se remplit d'or de droite à gauche et sort de la page.

   La caméra suit la récitation :
   - elle cadre le mot en cours et le suit de ligne en ligne ;
   - chaque pause de la voix déclenche un nouveau plan ;
   - elle va plus vite quand le récitant accélère, et respire avec la voix ;
   - les plans, leurs angles et leurs dérives sont tirés au hasard à partir
     d'une graine propre à chaque vidéo : deux vidéos ne se ressemblent pas.

   Les bandeaux du haut (traduction) et du bas (référence, signature) restent
   à plat, par-dessus la scène, pour rester lisibles. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as fontkit from 'fontkit';

const W = 1080, H = 1920;
const U = 1 / 100;                       // 100 px de la vidéo = 1 unité
const wx = (x) => (x - W / 2) * U;
const wy = (y) => (H / 2 - y) * U;
const GOLD = new THREE.Color('#D9AE5F');
const HOT = new THREE.Color('#FFE3A3');
const IVORY = new THREE.Color('#D6CDB9');
const DEPTH = 0.26;                      // profondeur d'extrusion, en em
const BASE = 0.285;                      // décalage ligne de base / milieu (textBaseline middle)

/** Générateur pseudo-aléatoire à graine (mulberry32). */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const fonts = new Map();
function loadFont(url) {
  if (!fonts.has(url)) {
    fonts.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then((b) => fontkit.create(new Uint8Array(b))));
  }
  return fonts.get(url);
}

/* ---------------------------------------------------------- Géométrie */

const glyphCache = new WeakMap();
function glyphGeometry(font, glyph) {
  let cache = glyphCache.get(font);
  if (!cache) { cache = new Map(); glyphCache.set(font, cache); }
  if (cache.has(glyph.id)) return cache.get(glyph.id);
  const sp = new THREE.ShapePath();
  for (const c of glyph.path.commands) {
    const a = c.args;
    if (c.command === 'moveTo') sp.moveTo(a[0], a[1]);
    else if (c.command === 'lineTo') sp.lineTo(a[0], a[1]);
    else if (c.command === 'quadraticCurveTo') sp.quadraticCurveTo(a[0], a[1], a[2], a[3]);
    else if (c.command === 'bezierCurveTo') sp.bezierCurveTo(a[0], a[1], a[2], a[3], a[4], a[5]);
    else if (c.command === 'closePath' && sp.currentPath && sp.currentPath.curves.length) sp.currentPath.closePath();
  }
  let geo = null;
  const shapes = sp.toShapes(true);
  if (shapes.length) {
    const em = font.unitsPerEm;
    geo = new THREE.ExtrudeGeometry(shapes, {
      depth: DEPTH * em, curveSegments: 4, steps: 1,
      bevelEnabled: true, bevelThickness: 0.035 * em, bevelSize: 0.014 * em, bevelSegments: 2,
    });
    // Face avant au niveau 0 (plus le biseau), le corps s'enfonce vers -z.
    geo.translate(0, 0, -DEPTH * em);
    geo.deleteAttribute('uv');
  }
  cache.set(glyph.id, geo);
  return geo;
}

/** Un mot (une ou plusieurs glyphes QPC), composé de droite à gauche. Origine : bord droit. */
function wordGeometry(font, text) {
  const parts = [];
  let x = 0;
  for (const ch of text) {
    const gl = font.glyphForCodePoint(ch.codePointAt(0));
    x -= gl.advanceWidth;
    const g = glyphGeometry(font, gl);
    if (g) { const c = g.clone(); c.translate(x, 0, 0); parts.push(c); }
  }
  const geo = parts.length > 1 ? mergeGeometries(parts) : parts[0] || null;
  if (geo) geo.computeBoundingSphere();
  return { geo, width: -x };
}

/* ---------------------------------------------------------- Matières */

/** Ivoire mat avant récitation, or poli après ; une lueur à la frontière. */
function wordMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: IVORY, metalness: 0.25, roughness: 0.42 });
  const u = { uSplit: { value: 1e9 }, uGlow: { value: 0 }, uGold: { value: GOLD }, uHot: { value: HOT } };
  m.userData.u = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = 'varying float vLX;\n' + sh.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vLX = position.x;');
    sh.fragmentShader = 'uniform float uSplit; uniform float uGlow; uniform vec3 uGold; uniform vec3 uHot; varying float vLX;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
  float gold = step(uSplit, vLX);
  float edge = exp(-abs(vLX - uSplit) / 260.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, uGold, gold);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.24, gold);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  metalnessFactor = mix(metalnessFactor, 1.0, gold);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += uHot * (edge * uGlow + gold * uGlow * 0.12);');
  };
  m.customProgramCacheKey = () => 'relief-word';
  return m;
}

function texture(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  return t;
}

/** Cadre doré extrudé : un rectangle évidé. */
function frameMesh(x0, y0, x1, y1, w, depth, mat) {
  const s = new THREE.Shape();
  s.moveTo(wx(x0), wy(y0)); s.lineTo(wx(x1), wy(y0)); s.lineTo(wx(x1), wy(y1)); s.lineTo(wx(x0), wy(y1)); s.closePath();
  const h = new THREE.Path();
  h.moveTo(wx(x0 + w), wy(y0 + w)); h.lineTo(wx(x0 + w), wy(y1 - w)); h.lineTo(wx(x1 - w), wy(y1 - w)); h.lineTo(wx(x1 - w), wy(y0 + w)); h.closePath();
  s.holes.push(h);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: depth * 0.3, bevelSize: w * U * 0.25, bevelSegments: 2 });
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

/* ------------------------------------------------------------- Scène */

export function createRelief(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.autoClear = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#04070D');
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;

  // Fond : l'ardoise de la page, sombre, qui reçoit les ombres des lettres.
  const slate = new THREE.Mesh(new THREE.PlaneGeometry(40, 40),
    new THREE.MeshStandardMaterial({ color: '#0C1424', roughness: 0.88, metalness: 0.05 }));
  slate.position.z = -DEPTH * 0.64 - 0.02;
  slate.receiveShadow = true;
  scene.add(slate);

  const hemi = new THREE.HemisphereLight('#9FB4D8', '#0A0D14', 0.35);
  scene.add(hemi);
  const key = new THREE.DirectionalLight('#FFE6BF', 2.6);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -7, right: 7, top: 8, bottom: -9, near: 1, far: 40 });
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.01;
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight('#7FA6FF', 0.9);
  scene.add(rim);
  const voice = new THREE.PointLight('#FFC978', 0, 6, 1.6);
  scene.add(voice);

  const pageGroup = new THREE.Group();
  scene.add(pageGroup);

  // Bandeaux, à plat par-dessus la scène.
  const hud = new THREE.Scene();
  const hudCam = new THREE.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, -1, 1);
  const fade = (y0, y1, a0, a1) => {
    const g = new THREE.PlaneGeometry(W, y1 - y0);
    const m = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false,
      uniforms: { a0: { value: a0 }, a1: { value: a1 } },
      vertexShader: 'varying float v; void main(){ v = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform float a0; uniform float a1; varying float v; void main(){ float a = mix(a1, a0, v); gl_FragColor = vec4(0.016,0.027,0.05, a*a*(3.0-2.0*a)); }',
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.y = H / 2 - (y0 + y1) / 2;
    hud.add(mesh);
  };
  fade(0, 470, 0.94, 0);
  fade(1540, H, 0, 0.94);
  const band = (y0, h) => {
    const c = document.createElement('canvas'); c.width = W; c.height = h;
    const t = texture(c);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, h), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false }));
    mesh.position.y = H / 2 - (y0 + h / 2);
    hud.add(mesh);
    return { canvas: c, tex: t };
  };
  const top = band(0, 380), bottom = band(1600, 320);

  const camera = new THREE.PerspectiveCamera(32, W / H, 0.1, 200);
  const halfTan = Math.tan(THREE.MathUtils.degToRad(16));
  const WIDE = 5.6 / (halfTan * W / H);  // distance où la page entière tient en largeur

  let words = [], extras = [], C = new THREE.Vector3(), rand = Math.random;
  let shot = null, shotAt = 0, lastShot = '', pauseFired = true, quietSince = 0, speaking = 0;
  let camPos = new THREE.Vector3(0, -6, WIDE * 1.25), camLook = new THREE.Vector3();
  const focusPt = new THREE.Vector3(), focusSm = new THREE.Vector3();
  let lvl = 0, pace = 0, prevSum = 0, lastNow = 0, t0 = 0;

  function clear() {
    for (const o of [...pageGroup.children]) {
      pageGroup.remove(o);
      o.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose()); } });
    }
    words = []; extras = [];
  }

  /**
   * layout : { words:[{t,xr,y,size}], basmalas:[{t,cx,y,size}], headers:[{canvas,y,h}],
   *            frame:{top,bottom}, pageFont, bsmlFont }
   */
  async function setPage(layout, seed) {
    const [font, bsml] = await Promise.all([loadFont(layout.pageFont), loadFont(layout.bsmlFont)]);
    clear();
    rand = rng(seed || Date.now());
    const add = (f, text, xr, y, size, center) => {
      const { geo, width } = wordGeometry(f, text);
      const s = size / f.unitsPerEm * U;
      const right = center ? xr + width * (size / f.unitsPerEm) / 2 : xr;
      const mat = wordMaterial();
      const mesh = new THREE.Mesh(geo || new THREE.BufferGeometry(), mat);
      mesh.scale.set(s, s, s);
      mesh.castShadow = true; mesh.receiveShadow = true;
      const g = new THREE.Group();
      g.position.set(wx(right), wy(y) - BASE * size * U, 0);
      g.add(mesh);
      pageGroup.add(g);
      const w = {
        g, mat, width, em: f.unitsPerEm,
        cx: wx(right) - width * s / 2, cy: wy(y),
        d: 0, prevD: 0, pop: 0, lift: 0, delay: 0,
      };
      words.push(w);
      return w;
    };
    for (const w of layout.words) add(font, w.t, w.xr, w.y, w.size, false);
    for (const b of layout.basmalas) add(bsml, b.t, b.cx, b.y, b.size, true);
    // Bandeaux de sourate : l'enluminure reste une image, posée en léger relief.
    for (const h of layout.headers) {
      const t = texture(h.canvas);
      const m = new THREE.Mesh(new THREE.BoxGeometry(h.canvas.width * U, h.h * U, 0.06),
        [0, 0, 0, 0].map(() => new THREE.MeshStandardMaterial({ color: '#8C6A33', metalness: 1, roughness: 0.35 }))
          .concat([new THREE.MeshStandardMaterial({ map: t, metalness: 0.6, roughness: 0.4, emissive: '#FFFFFF', emissiveMap: t, emissiveIntensity: 0.25 }),
            new THREE.MeshStandardMaterial({ color: '#000' })]));
      m.position.set(0, wy(h.y), -0.01);
      m.receiveShadow = true;
      pageGroup.add(m);
      extras.push(m);
    }
    const gold = new THREE.MeshStandardMaterial({ color: '#B8893F', metalness: 1, roughness: 0.3 });
    const f = layout.frame;
    pageGroup.add(frameMesh(40, f.top - 34, W - 40, f.bottom + 34, 10, 0.05, gold));
    pageGroup.add(frameMesh(54, f.top - 20, W - 54, f.bottom + 20, 4, 0.03, gold));
    C.set(0, wy((f.top + f.bottom) / 2), 0);

    // Entrée : les mots sortent de l'ardoise, ligne après ligne, en ordre de lecture.
    const n = words.length;
    words.forEach((w, i) => { w.delay = 0.1 + (i / n) * 1.1 + rand() * 0.2; w.lift = -DEPTH * 2; });
    shot = null; lastShot = ''; t0 = 0; pauseFired = true; lvl = 0; pace = 0; prevSum = 0;
    camPos.set(C.x + (rand() - 0.5) * 2, C.y - 9, WIDE * 1.3);
    camLook.copy(C);
    focusSm.copy(C);
  }

  /* --------------------------------------------------------- Plans */

  const SHOTS = ['wide', 'near', 'graze', 'line', 'near', 'graze', 'line'];
  function pickShot(t) {
    let type;
    do type = SHOTS[Math.floor(rand() * SHOTS.length)]; while (type === lastShot);
    lastShot = type;
    // Angle autour de la normale : surtout depuis le bas de la page, parfois de côté ou d'en haut.
    const from = rand() < 0.78 ? -Math.PI / 2 : Math.PI / 2;
    const az = from + (rand() - 0.5) * (type === 'graze' ? 2.2 : 1.6);
    const P = {
      wide: { dist: WIDE * (0.98 + rand() * 0.08), tilt: 0.06 + rand() * 0.16 },
      near: { dist: 9 + rand() * 4, tilt: 0.38 + rand() * 0.3 },
      graze: { dist: 6.5 + rand() * 3, tilt: 0.95 + rand() * 0.22 },
      line: { dist: 14 + rand() * 5, tilt: 0.5 + rand() * 0.3 },
    }[type];
    shot = { type, az, ...P, drift: (rand() < 0.5 ? -1 : 1) * (0.025 + rand() * 0.05), roll: (rand() - 0.5) * 0.08 };
    shotAt = t;
    shot.hold = 6 + rand() * 6;
  }

  const goalPos = new THREE.Vector3(), goalLook = new THREE.Vector3();
  function shotGoal(dt) {
    const s = shot;
    s.az += s.drift * dt * (1 + pace * 0.6);
    const look = s.type === 'wide' ? C : s.type === 'line' ? new THREE.Vector3(C.x * 0.3 + focusSm.x * 0.7, focusSm.y, 0) : focusSm;
    const dist = s.dist * (1 - lvl * 0.07);
    goalLook.copy(look);
    goalPos.set(
      look.x + Math.sin(s.tilt) * Math.cos(s.az) * dist,
      look.y + Math.sin(s.tilt) * Math.sin(s.az) * dist,
      look.z + Math.cos(s.tilt) * dist,
    );
  }

  /**
   * st : { d:Float32Array (avancée 0..1 de chaque mot, mots puis basmalas),
   *        level, drawTop(ctx), drawBottom(ctx) }
   */
  function render(now, st) {
    if (!t0) { t0 = now; lastNow = now; }
    const dt = Math.min(0.1, (now - lastNow) / 1000); lastNow = now;
    const t = (now - t0) / 1000;
    lvl += ((st.level || 0) - lvl) * Math.min(1, dt * 8);

    // Rythme : mots récités par seconde, lissé.
    let sum = 0, focus = -1;
    for (let i = 0; i < words.length; i++) {
      const d = st.d ? st.d[i] || 0 : 0;
      sum += d;
      if (d > 0) focus = i;
    }
    const rate = Math.max(0, sum - prevSum) / Math.max(dt, 1e-3); prevSum = sum;
    pace += (Math.min(4, rate) - pace) * Math.min(1, dt * 0.8);

    // Pauses : après avoir parlé, un silence d'une demi-seconde change de plan.
    if (lvl > 0.1) { speaking = t; pauseFired = false; }
    if (lvl < 0.05 && !pauseFired && t - speaking > 0.5 && t - shotAt > 3.2) { pauseFired = true; pickShot(t); }
    if (!shot) { pickShot(t); Object.assign(shot, { type: 'wide', dist: WIDE * 1.02, tilt: 0.12, hold: 4 + rand() * 2 }); lastShot = 'wide'; }
    if (t - shotAt > shot.hold) pickShot(t);

    if (focus >= 0) focusPt.set(words[focus].cx, words[focus].cy, 0); else focusPt.copy(C);
    focusSm.lerp(focusPt, Math.min(1, dt * (1.2 + pace * 0.5)));

    shotGoal(dt);
    const k = Math.min(1, dt * (0.9 + pace * 0.25 + lvl * 0.6));
    camPos.lerp(goalPos, k);
    camLook.lerp(goalLook, Math.min(1, k * 1.4));
    camera.position.copy(camPos);
    camera.up.set(Math.sin(shot.roll), Math.cos(shot.roll), 0);
    camera.lookAt(camLook);

    // Lumière rasante qui tourne lentement ; la voix allume une lumière chaude sur le mot.
    const la = t * 0.16 + 0.8;
    key.position.set(focusSm.x + Math.cos(la) * 9, focusSm.y + Math.sin(la) * 9, 5.5);
    key.target.position.set(focusSm.x, focusSm.y, 0);
    key.intensity = 2.3 + lvl * 1.6;
    rim.position.set(-Math.cos(la) * 6, -Math.sin(la) * 6, 3);
    voice.position.set(focusSm.x, focusSm.y - 0.4, 1.1);
    voice.intensity = 3 + lvl * 26;

    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const d = st.d ? st.d[i] || 0 : 0;
      if (d >= 1 && w.prevD < 1) w.pop = 1;
      w.prevD = d;
      w.pop *= Math.exp(-dt / 0.7);
      const current = d > 0 && d < 1;
      const intro = Math.min(1, Math.max(0, (t - w.delay) / 0.9));
      const ease = 1 - Math.pow(1 - intro, 3);
      const goal = (current ? 0.16 + lvl * 0.3 : 0) + w.pop * 0.22;
      w.lift += (goal - w.lift) * Math.min(1, dt * 6);
      w.g.position.z = -DEPTH * 1.3 * (1 - ease) + w.lift;
      const u = w.mat.userData.u;
      u.uSplit.value = d >= 1 ? -1e9 : d <= 0 ? 1e9 : -d * w.width;
      u.uGlow.value = current ? 0.7 + lvl * 1.8 : w.pop * 0.8;
    }

    if (st.drawTop) { const g = top.canvas.getContext('2d'); g.clearRect(0, 0, W, 380); st.drawTop(g); top.tex.needsUpdate = true; }
    if (st.drawBottom) { const g = bottom.canvas.getContext('2d'); g.clearRect(0, 0, W, 320); st.drawBottom(g); bottom.tex.needsUpdate = true; }

    renderer.clear();
    renderer.render(scene, camera);
    renderer.clearDepth();
    renderer.render(hud, hudCam);
  }

  return { setPage, render, get count() { return words.length; } };
}
