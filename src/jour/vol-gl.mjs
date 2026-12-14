/* Rendu WebGL du « verset en vol » : chaque mot de la page est extrudé à
   partir des contours vectoriels de la police du mushaf (QPC V1), avec un
   biseau très arrondi et de légères bosses, comme une pâte modelée à la main.
   La Terre et la Lune sont de vraies sphères texturées. Le moteur rend dans
   son propre canvas, que la vidéo recopie à chaque image. Les volumes des
   mots se fabriquent à la demande, un peu en avant de la voix. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as fontkit from 'fontkit';
import { createMondeGL } from './vol-monde-gl.mjs';

const BASE = 0.285;   // ligne de base sous le milieu du em (textBaseline middle)

function shapesOf(glyph) {
  const sp = new THREE.ShapePath();
  for (const c of glyph.path.commands) {
    const a = c.args;
    if (c.command === 'moveTo') sp.moveTo(a[0], a[1]);
    else if (c.command === 'lineTo') sp.lineTo(a[0], a[1]);
    else if (c.command === 'quadraticCurveTo') sp.quadraticCurveTo(a[0], a[1], a[2], a[3]);
    else if (c.command === 'bezierCurveTo') sp.bezierCurveTo(a[0], a[1], a[2], a[3], a[4], a[5]);
    else if (c.command === 'closePath' && sp.currentPath && sp.currentPath.curves.length) sp.currentPath.closePath();
  }
  return sp.toShapes(true);
}

/** Trame tissée : des fils fins en diagonale, croisés dessus-dessous, pour
    que le tube ait l'air d'un trait de fil enroulé et tissé. */
function weaveTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d'), img = x.createImageData(S, S), d = img.data;
  const P = 16;   // pas d'un fil
  for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
    const a = (px + py) / P, b = (px - py + S) / P;
    const fa = 0.5 - 0.5 * Math.cos(a * Math.PI * 2), fb = 0.5 - 0.5 * Math.cos(b * Math.PI * 2);
    const over = (Math.floor(a) + Math.floor(b)) % 2 === 0;           // dessus-dessous
    const v = over ? 0.25 + 0.75 * Math.sqrt(fa) : 0.25 + 0.75 * Math.sqrt(fb);
    const i = (py * S + px) * 4, k = Math.round(v * 220 + 18);
    d[i] = d[i + 1] = d[i + 2] = k; d[i + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function createVerseGL(tex) {
  const canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.06).texture;
  scene.environmentIntensity = 0.75;
  scene.fog = new THREE.Fog(0x000000, 26, 95);   // les mots lointains se fondent dans le noir

  const key = new THREE.DirectionalLight(0xfff0dc, 2.6);
  const rim = new THREE.DirectionalLight(0x8fb4ff, 1.1);
  const fill = new THREE.HemisphereLight(0x5a6c8f, 0x090a0c, 0.25);
  const voice = new THREE.PointLight(0xffc77a, 0, 5, 1.8);
  scene.add(key, key.target, rim, rim.target, fill, voice);

  const grain = weaveTexture();
  grain.repeat.set(1 / 70, 1 / 70);   // un fil tous les ~4 % du em
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 200);

  let font = null, em = 1000, words = [], meshes = [];

  /* Matière des lettres et lumière, selon le monde (voir vol-monde.mjs). */
  const LOOK0 = { color: 0xe7ddc8, sheen: 0xfff1d6, rough: 0.5, fog: 0x000000, fogNear: 26, fogFar: 95 };
  const LUM0 = { key: 0xfff0dc, keyI: 2.6, rim: 0x8fb4ff, rimI: 1.1, sky: 0x5a6c8f, ground: 0x090a0c, hemiI: 0.25, env: 0.75 };
  let look = LOOK0;
  const monde = createMondeGL(renderer);
  function setLook(mots, lum) {
    look = mots ? { ...LOOK0, fogNear: 34, fogFar: 130, ...mots } : LOOK0;
    const L = lum || LUM0;
    key.color.set(L.key); key.intensity = L.keyI; rim.color.set(L.rim); rim.intensity = L.rimI;
    fill.color.set(L.sky); fill.groundColor.set(L.ground); fill.intensity = L.hemiI;
    scene.environmentIntensity = L.env;
    scene.fog.color.set(look.fog); scene.fog.near = look.fogNear; scene.fog.far = look.fogFar;
    for (const M of meshes) if (M && M.mesh) { M.mesh.material.color.set(look.color); M.mesh.material.sheenColor.set(look.sheen); M.mesh.material.roughness = look.rough; }
  }

  /** Nouvelle page : la police de la page et la liste de ses mots ({ t }). */
  async function setWords(fontUrl, list) {
    const buf = new Uint8Array(await (await fetch(fontUrl)).arrayBuffer());
    for (const M of meshes) if (M) { scene.remove(M.mesh); M.mesh.geometry.dispose(); M.mesh.material.dispose(); }
    font = fontkit.create(buf); em = font.unitsPerEm;
    words = list; meshes = new Array(list.length).fill(null);
  }
  /** Fabrique le volume d'un mot (quelques millisecondes) s'il n'existe pas encore. */
  function build(i) {
    if (meshes[i] || !font || !words[i]) return meshes[i];
    const w = words[i];
    const parts = [];
    let x = 0;
    for (const ch of w.t) {
      if (ch === ' ') continue;
      const gl = font.glyphForCodePoint(ch.codePointAt(0));
      x -= gl.advanceWidth;
      const sh = shapesOf(gl);
      if (!sh.length) continue;
      const g = new THREE.ExtrudeGeometry(sh, {
        // Un trait cylindrique : le biseau, en quart de cercle, part du contour
        // même de la lettre (décalage négatif) et monte jusqu'à son axe ; presque
        // pas de flanc droit. La lettre garde son dessin, mais en tube arrondi.
        depth: 0.022 * em, curveSegments: 9, steps: 1,
        bevelEnabled: true, bevelThickness: 0.032 * em, bevelSize: 0.019 * em, bevelOffset: -0.015 * em, bevelSegments: 10,
      });
      g.translate(x, 0, 0); parts.push(g);
    }
    if (!parts.length) { meshes[i] = { mesh: null, empty: true }; return meshes[i]; }
    const geo = parts.length > 1 ? mergeGeometries(parts) : parts[0];
    if (parts.length > 1) parts.forEach((p) => p.dispose());
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    // Centre sur la largeur d'avance (comme le texte 2D), ligne de base sous le milieu, face avant à z = 0.
    geo.translate(-x / 2, -BASE * em, -bb.max.z);
    geo.computeVertexNormals();
    const u = { uSplit: { value: 1e9 }, uGlow: { value: 0 }, uDone: { value: 0 }, uT: { value: 0 }, uSeed: { value: (i * 2.399) % 10 } };
    const mat = new THREE.MeshPhysicalMaterial({
      color: look.color, roughness: look.rough, metalness: 0.0,
      sheen: 0.6, sheenRoughness: 0.5, sheenColor: new THREE.Color(look.sheen),
      clearcoat: 0.18, clearcoatRoughness: 0.55,
      bumpMap: grain, bumpScale: 0.45,
    });
    mat.userData.u = u;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = 'uniform float uT; uniform float uSeed; varying float vLX;\n' + sh.vertexShader
        .replace('#include <begin_vertex>', `#include <begin_vertex>
  vLX = position.x;
  // Pâte modelée : de lentes bosses qui respirent, jamais deux mots pareils.
  float lump = sin(position.x * 0.0061 + uSeed) * sin(position.y * 0.0083 - uSeed * 1.3);
  transformed += normal * lump * 1.5;
  transformed.z += sin(position.x * 0.0021 + uSeed) * 22.0;`);
      sh.fragmentShader = 'uniform float uSplit; uniform float uGlow; uniform float uDone; varying float vLX;\n' + sh.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
  float gold = max(uDone, step(uSplit, vLX));
  float edge = exp(-abs(vLX - uSplit) / 140.0) * (1.0 - uDone);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.56, 0.17), gold);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.28, gold);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  metalnessFactor = mix(metalnessFactor, 1.0, gold);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += vec3(1.0, 0.78, 0.42) * (edge * uGlow * 1.4);');
    };
    mat.customProgramCacheKey = () => 'verse-clay';
    const mesh = new THREE.Mesh(geo, mat);
    mesh.matrixAutoUpdate = false;
    // Le shader déplace les sommets : pas d'élimination hors champ, qui faisait
    // parfois disparaître un mot au bord de l'image.
    mesh.frustumCulled = false;
    scene.add(mesh);
    meshes[i] = { mesh, u, w: -x };
    return meshes[i];
  }
  /** Libère les mots déjà loin derrière la voix. */
  function drop(i) {
    const M = meshes[i];
    if (!M || !M.mesh) return;
    scene.remove(M.mesh); M.mesh.geometry.dispose(); M.mesh.material.dispose(); meshes[i] = null;
  }

  /* La Terre et la Lune, en vraies sphères texturées (cartes NASA Blue Marble,
     lumières nocturnes, nuages), éclairées par le soleil de la scène. */
  const loader = new THREE.TextureLoader();
  const T = (url, srgb) => { const t = loader.load(url); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const bodies = new THREE.Scene();
  const sunU = { value: new THREE.Vector3(1, 0, 0) }, timeU = { value: 0 };
  const earthMat = new THREE.ShaderMaterial({
    uniforms: { dayMap: { value: T(tex.day, false) }, nightMap: { value: T(tex.night, false) }, specMap: { value: T(tex.spec, false) }, cloudMap: { value: T(tex.clouds, false) }, sunDir: sunU, uT: timeU },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main(){ vUv = uv; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform sampler2D dayMap, nightMap, specMap, cloudMap; uniform vec3 sunDir; uniform float uT;
      varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      vec3 lin(vec3 c){ return pow(c, vec3(2.2)); }
      void main(){
        vec3 N = normalize(vN), V = normalize(cameraPosition - vW), L = normalize(sunDir);
        float ndl = dot(N, L);
        float cl = texture2D(cloudMap, vUv + vec2(uT * 0.0015, 0.0)).r;
        float clS = texture2D(cloudMap, vUv + vec2(uT * 0.0015 + 0.0025, 0.0015)).r;   // ombre des nuages au sol
        vec3 day = lin(texture2D(dayMap, vUv).rgb) * (1.0 - clS * 0.35);
        day = mix(day, vec3(0.92), cl * 0.92);
        float lit = smoothstep(-0.05, 0.35, ndl);
        vec3 col = day * max(ndl, 0.0) * 1.45;
        col += lin(texture2D(nightMap, vUv).rgb) * (1.0 - smoothstep(-0.2, 0.08, ndl)) * (1.0 - cl) * 1.6;
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 55.0) * texture2D(specMap, vUv).r * (1.0 - cl) * step(0.0, ndl);
        col += vec3(1.0, 0.92, 0.78) * spec * 1.2;
        // diffusion atmosphérique vue au bord, côté jour ; ligne du crépuscule orangée
        float fres = pow(1.0 - max(dot(N, V), 0.0), 2.6);
        col = mix(col, vec3(0.28, 0.52, 1.0) * (0.4 + lit), fres * smoothstep(-0.15, 0.4, ndl) * 0.85);
        col += vec3(1.0, 0.45, 0.15) * exp(-abs(ndl) * 14.0) * 0.12 * (1.0 - cl * 0.5);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    fog: false,
  });
  const atmoMat = new THREE.ShaderMaterial({
    uniforms: { sunDir: sunU },
    vertexShader: `varying vec3 vN; varying vec3 vW; void main(){ vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 sunDir; varying vec3 vN; varying vec3 vW;
      void main(){ vec3 N = normalize(vN), V = normalize(cameraPosition - vW);
        float rim = pow(clamp(1.0 + dot(N, V) * 1.0, 0.0, 1.0), 3.5);
        float lit = smoothstep(-0.35, 0.5, dot(-N, -normalize(sunDir)) * -1.0 + 0.0);
        lit = smoothstep(-0.4, 0.6, dot(N, normalize(sunDir)));
        vec3 c = vec3(0.30, 0.58, 1.0) * rim * (0.08 + lit) * 1.6;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
  });
  const moonMap = T(tex.moon, true);
  const moonMat = new THREE.ShaderMaterial({
    uniforms: { map: { value: moonMap }, sunDir: sunU },
    vertexShader: `varying vec2 vUv; varying vec3 vN; void main(){ vUv = uv; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 sunDir; varying vec2 vUv; varying vec3 vN;
      void main(){ vec3 c = texture2D(map, vUv).rgb; float l = max(dot(normalize(vN), normalize(sunDir)), 0.0);
        gl_FragColor = vec4(c * pow(l, 0.8) * 1.25 + c * 0.012, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    fog: false,
  });
  const sphere = new THREE.SphereGeometry(1, 128, 96);
  const earth = new THREE.Mesh(sphere, earthMat), atmo = new THREE.Mesh(sphere, atmoMat), moon = new THREE.Mesh(sphere, moonMat);
  bodies.add(earth, atmo, moon);
  const bodyCam = new THREE.PerspectiveCamera(30, 1, 1, 5000);

  /** st : { cam, fovY, sun:[x,y,z], t, list:[{kind:'earth'|'moon', d:[x,y,z], ang}] } */
  function renderBodies(st) {
    if (renderer.domElement.width !== st.W || renderer.domElement.height !== st.H) { renderer.setSize(st.W, st.H, false); }
    bodyCam.fov = st.fovY; bodyCam.aspect = st.W / st.H; bodyCam.updateProjectionMatrix();
    bodyCam.position.set(0, 0, 0); bodyCam.up.set(...st.cam.Up);
    const f = new THREE.Vector3(st.cam.L[0] - st.cam.C[0], st.cam.L[1] - st.cam.C[1], st.cam.L[2] - st.cam.C[2]);
    bodyCam.lookAt(f);
    sunU.value.set(...st.sun); timeU.value = st.t;
    earth.visible = atmo.visible = moon.visible = false;
    const D = 1000;
    for (const b of st.list) {
      const R = D * Math.sin(b.ang);
      const m = b.kind === 'earth' ? earth : moon;
      m.visible = true; m.position.set(b.d[0] * D, b.d[1] * D, b.d[2] * D); m.scale.setScalar(R);
      m.rotation.set(0.41, st.t * 0.012 + (b.kind === 'earth' ? 2.2 : 0.4), 0);
      if (b.kind === 'earth') { atmo.visible = true; atmo.position.copy(m.position); atmo.scale.setScalar(R * 1.016); }
    }
    renderer.render(bodies, bodyCam);
    return canvas;
  }

  const m4 = new THREE.Matrix4(), vX = new THREE.Vector3(), vY = new THREE.Vector3(), vZ = new THREE.Vector3();
  /**
   * st : { cam:{C,L,Up}, fovY, light:[x,y,z], lv, t, words:[{O,T,U,B,reveal,d,alpha,visible}] }
   */
  function render(st) {
    if (renderer.domElement.width !== st.W || renderer.domElement.height !== st.H) { renderer.setSize(st.W, st.H, false); }
    camera.fov = st.fovY; camera.aspect = st.W / st.H;
    if (st.shift) camera.setViewOffset(st.W, st.H, -st.shift[0], -st.shift[1], st.W, st.H); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    camera.position.set(...st.cam.C); camera.up.set(...st.cam.Up); camera.lookAt(...st.cam.L);
    const Lg = st.light;
    key.position.set(st.cam.L[0] + Lg[0] * 10, st.cam.L[1] + Lg[1] * 10, st.cam.L[2] + Lg[2] * 10);
    key.target.position.set(...st.cam.L);
    if (st.rim) rim.position.set(st.cam.L[0] + st.rim[0] * 8, st.cam.L[1] + st.rim[1] * 8, st.cam.L[2] + st.rim[2] * 8);
    else rim.position.set(st.cam.L[0] - Lg[0] * 8, st.cam.L[1] + 3, st.cam.L[2] - Lg[2] * 8);
    rim.target.position.set(...st.cam.L);
    if (st.focus) voice.position.set(st.focus[0], st.focus[1], st.focus[2]);
    voice.intensity = 0.4 + st.lv * 9;
    for (let i = 0; i < meshes.length; i++) {
      const M = meshes[i], q = st.words[i];
      if (!M || !M.mesh) continue;
      M.mesh.visible = Boolean(q && q.visible);
      if (!M.mesh.visible) continue;
      const s = (1 / em) * (0.25 + 0.75 * q.reveal);
      vX.set(-q.T[0], -q.T[1], -q.T[2]).multiplyScalar(s);
      vY.set(...q.U).multiplyScalar(s); vZ.set(...q.B).multiplyScalar(s);
      m4.makeBasis(vX, vY, vZ).setPosition(q.O[0], q.O[1], q.O[2]);
      M.mesh.matrix.copy(m4); M.mesh.matrixWorldNeedsUpdate = true;
      const u = M.u;
      u.uT.value = st.t;
      u.uDone.value = q.d >= 1 ? 1 : 0;
      u.uSplit.value = q.d <= 0 ? 1e9 : M.w / 2 - q.d * M.w;
      u.uGlow.value = q.d > 0 && q.d < 1 ? 0.6 + st.lv * 1.6 : 0;
      M.mesh.material.opacity = q.alpha;
      M.mesh.material.transparent = q.alpha < 0.99;
    }
    renderer.render(scene, camera);
    return canvas;
  }
  return { setWords, build, drop, render, renderBodies, canvas, built: (i) => Boolean(meshes[i]), setLook, monde };
}
