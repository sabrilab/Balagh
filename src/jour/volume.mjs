/* Une page par jour — version « en volume ».

   La page du mushaf, déjà dessinée en 2D par jour.js, devient la face d'une
   plaque posée dans l'espace. La caméra décrit une boucle qui se répète à
   l'identique, et le décor tourne juste assez pour retomber sur lui-même à
   chaque tour : la vidéo peut boucler sans à-coup.

   Le nombre d'or règle les proportions :
   - période de la caméra 21 s, dérive verticale sur 13 s puis 8 s : trois
     nombres de Fibonacci consécutifs, dont les rapports valent φ ;
   - anneaux d'étoiles à des rayons r₀·φⁿ, huit étoiles par anneau, décalées
     de l'angle d'or d'un anneau à l'autre ;
   - le décor tourne de 1/8 de tour par cycle : avec huit étoiles par
     anneau, chaque cycle redonne exactement la même image.
   Rien ici ne représente d'être animé : étoiles géométriques et lumière. */
import * as THREE from 'three';

const PHI = (1 + Math.sqrt(5)) / 2;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const CYCLE = 21;                 // secondes, une boucle complète de caméra
const PX = 1 / 1000;              // 1 000 px de la vidéo = 1 unité

function texture(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  return t;
}

/** Étoile à huit branches, en trait : deux carrés croisés. */
function starGeometry(r) {
  const pts = [];
  for (const rot of [0, Math.PI / 4]) {
    for (let k = 0; k <= 4; k++) {
      const t = rot + Math.PI / 4 + (k % 4) * Math.PI / 2;
      pts.push(new THREE.Vector3(r * Math.cos(t), r * Math.sin(t), 0));
    }
    pts.push(new THREE.Vector3(NaN, NaN, NaN));
  }
  // Deux boucles séparées : on les rend en segments.
  const seg = [];
  for (let i = 0; i < pts.length - 1; i++) {
    if (Number.isNaN(pts[i].x) || Number.isNaN(pts[i + 1].x)) continue;
    seg.push(pts[i], pts[i + 1]);
  }
  return new THREE.BufferGeometry().setFromPoints(seg);
}

export function createVolume(canvas, layers) {
  const W = 1080, H = 1920;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#070C16');
  scene.fog = new THREE.Fog('#070C16', 4.2, 9);

  // Champ de vision : à 3,6 unités, l'écran couvre exactement la vidéo.
  const FOV = 30, DIST = (H * PX) / 2 / Math.tan((FOV / 2) * Math.PI / 180);
  const camera = new THREE.PerspectiveCamera(FOV, W / H, 0.1, 40);

  scene.add(new THREE.AmbientLight('#ffffff', 0.55));
  const key = new THREE.DirectionalLight('#FFE2B0', 2.2);
  scene.add(key);

  /* Décor : anneaux d'étoiles en profondeur. */
  const decor = new THREE.Group();
  const starMat = new THREE.LineBasicMaterial({ color: '#C9A25C', transparent: true, opacity: 0.45, fog: true });
  const r0 = 0.42;
  for (let n = 0; n < 7; n++) {
    const radius = r0 * PHI ** n;
    const size = 0.05 * PHI ** (n * 0.6);
    const geo = starGeometry(size);
    for (let k = 0; k < 8; k++) {
      const th = k * Math.PI / 4 + n * GOLDEN_ANGLE;
      const s = new THREE.LineSegments(geo, starMat);
      s.position.set(radius * Math.cos(th), radius * Math.sin(th), -1.4 - n * 0.55);
      s.rotation.z = th;
      decor.add(s);
    }
  }
  decor.position.y = -0.05;
  scene.add(decor);

  /* Halo doré derrière la page, qui respire avec la voix. */
  const haloCanvas = document.createElement('canvas');
  haloCanvas.width = haloCanvas.height = 256;
  const hg = haloCanvas.getContext('2d');
  const grd = hg.createRadialGradient(128, 128, 0, 128, 128, 128);
  grd.addColorStop(0, 'rgba(201,162,92,.55)'); grd.addColorStop(1, 'rgba(201,162,92,0)');
  hg.fillStyle = grd; hg.fillRect(0, 0, 256, 256);
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2),
    new THREE.MeshBasicMaterial({ map: texture(haloCanvas), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  halo.position.set(0, -0.05, -0.6);
  scene.add(halo);

  /* La plaque : face avant = la page, tranches dorées. */
  const tex = { top: texture(layers.top), page: texture(layers.page), bottom: texture(layers.bottom) };
  const pw = layers.page.width * PX, ph = layers.page.height * PX, depth = 0.045;
  const gold = new THREE.MeshStandardMaterial({ color: '#B8893A', metalness: 0.85, roughness: 0.32 });
  const back = new THREE.MeshStandardMaterial({ color: '#0B1220', metalness: 0.2, roughness: 0.8 });
  const face = new THREE.MeshBasicMaterial({ map: tex.page, toneMapped: false });
  const slab = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, depth), [gold, gold, gold, gold, face, back]);
  // Centre de la page dans la vidéo : 340 px + moitié de sa hauteur.
  const pageY = (H / 2 - (340 + layers.page.height / 2)) * PX;
  // La plaque occupe 1/φ^(1/4) ≈ 89 % de la largeur : assez de marge pour
  // que ses tranches dorées apparaissent quand la caméra tourne.
  const SCALE = 1 / PHI ** 0.25;
  slab.scale.setScalar(SCALE);
  slab.position.set(0, pageY, 0);
  scene.add(slab);

  // Reflet qui traverse la page une fois par cycle.
  const sheenCanvas = document.createElement('canvas');
  sheenCanvas.width = 512; sheenCanvas.height = 8;
  const sg = sheenCanvas.getContext('2d');
  const sgr = sg.createLinearGradient(0, 0, 512, 0);
  sgr.addColorStop(0, 'rgba(255,240,210,0)'); sgr.addColorStop(0.5, 'rgba(255,240,210,.10)'); sgr.addColorStop(1, 'rgba(255,240,210,0)');
  sg.fillStyle = sgr; sg.fillRect(0, 0, 512, 8);
  const sheen = new THREE.Mesh(new THREE.PlaneGeometry(pw * 0.5, ph * 1.4),
    new THREE.MeshBasicMaterial({ map: texture(sheenCanvas), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sheen.rotation.z = -0.35;
  const sheenClip = new THREE.Group();
  sheenClip.add(sheen);
  sheenClip.scale.setScalar(SCALE);
  sheenClip.position.set(0, pageY, (depth / 2) * SCALE + 0.002);
  scene.add(sheenClip);

  /* Titres et pied, en avant de la page : léger parallaxe. */
  function band(t, canvasEl, yTopPx, z) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(canvasEl.width * PX, canvasEl.height * PX),
      new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false }));
    m.position.set(0, (H / 2 - (yTopPx + canvasEl.height / 2)) * PX, z);
    scene.add(m);
    return m;
  }
  band(tex.top, layers.top, 0, 0.18);
  band(tex.bottom, layers.bottom, 1600, 0.12);

  function render(nowMs, level) {
    const t = nowMs / 1000;
    const u = (t % CYCLE) / CYCLE;                // 0 → 1, puis recommence
    const a = 2 * Math.PI * u;
    // Boucle de caméra : un huit (rapport 1:2), poussée douce, roulis léger.
    const yaw = 0.09 * Math.sin(a);
    const pitch = 0.055 * Math.sin(2 * a + Math.PI / PHI);
    const push = 1 - 0.07 * (1 - Math.cos(a)) / 2;
    const d = DIST * push;
    camera.position.set(d * Math.sin(yaw), pageY * 0.4 + d * Math.sin(pitch), d * Math.cos(yaw) * Math.cos(pitch));
    camera.up.set(Math.sin(0.012 * Math.sin(a)), 1, 0);
    camera.lookAt(0, pageY * 0.6, 0);

    key.position.set(Math.cos(a) * 3, 2.2, 2.6);
    decor.rotation.z = (u * Math.PI) / 4;         // 1/8 de tour : l'image se retrouve
    starMat.opacity = 0.4 + level * 0.5;
    halo.scale.setScalar(1 + level * 0.6);
    halo.material.opacity = 0.55 + level * 0.45;
    sheen.position.x = (u * 2 - 0.5) * pw * 1.6 - pw * 0.3;
    sheen.visible = Math.abs(sheen.position.x) < pw * 0.75;

    tex.top.needsUpdate = true;
    tex.page.needsUpdate = true;
    tex.bottom.needsUpdate = true;
    renderer.render(scene, camera);
  }

  return { render, canvas };
}
