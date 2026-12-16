/* Rendu WebGL des paysages (voir vol-monde.mjs) : un dôme de ciel, le relief
   le long du fil, l'eau, les sapins. Tout partage la même fonction de ciel :
   la brume prend la couleur de l'horizon dans la direction regardée et l'eau
   reflète le vrai ciel, soleil compris. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MONDES, terrain } from './vol-monde.mjs';

const SKY = /* glsl */`
uniform vec3 uZen, uHor, uBas, uSun, uSunCol;
uniform float uGlow, uCirrus, uStars, uAurora, uMoon, uT, uY0;
uniform vec2 uHaze;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1., 0.)), f.x), mix(h21(i + vec2(0., 1.)), h21(i + vec2(1., 1.)), f.x), f.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + vec2(17.1, -9.7); a *= .5; } return s; }
float fbm3(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 3; i++) { s += a * vn(p); p = p * 2.03 + vec2(17.1, -9.7); a *= .5; } return s * 1.14; }
vec3 skyBase(vec3 d){
  vec3 c = mix(uHor, uZen, pow(clamp(d.y, 0., 1.), 0.42));
  c = mix(c, uBas, (1. - smoothstep(-0.14, 0.0, d.y)));
  float sd = max(dot(d, uSun), 0.);
  c += uSunCol * (pow(sd, 5.) * 0.2 + pow(sd, 36.) * 0.45) * uGlow;
  return c;
}
vec3 skyFull(vec3 d){
  vec3 c = skyBase(d);
  float sd = max(dot(d, uSun), 0.);
  if (uMoon > 0.5) c += uSunCol * (smoothstep(0.99955, 0.99975, sd) * 1.5 + pow(sd, 400.) * 0.35);
  else c += uSunCol * (smoothstep(0.99962, 0.9999, sd) * 7. + pow(sd, 700.) * 1.4 * uGlow);
  if (d.y > 0.) {
    vec2 q = d.xz / (d.y + 0.12);
    if (uStars > 0.5) {
      vec3 g = d * 110., id = floor(g);
      float r = fract(sin(dot(id, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
      vec3 jit = fract(vec3(r * 17.3, r * 91.7, r * 53.1)) - .5;
      vec3 f = fract(g) - .5 - jit * .7;
      float tw = .7 + .3 * sin(uT * 2. + r * 60.);
      c += vec3(.85, .92, 1.) * step(.94, r) * (1. - smoothstep(0., .035 + .06 * fract(r * 29.), length(f))) * tw * smoothstep(.02, .22, d.y) * 1.6;
    }
    if (uAurora > 0.5) {
      float az = atan(d.x, -d.z);
      for (int k = 0; k < 2; k++) {
        float fk = float(k);
        float base = .1 + .09 * fk + .07 * sin(az * 2.3 + fk * 2. + uT * .02) + .05 * fbm3(vec2(az * 3. + fk * 5., uT * .015));
        float y = d.y - base;
        float cur = smoothstep(0., .025, y) * exp(-max(y, 0.) * (3.2 - fk));
        float rays = .45 + .55 * vn(vec2(az * 46. + fk * 9., uT * .12)) * (.6 + .4 * vn(vec2(az * 9., uT * .05 + fk)));
        vec3 ac = mix(vec3(.12, 1., .5), vec3(.5, .25, .95), smoothstep(.05, .5, y));
        c += ac * cur * rays * (.55 - .2 * fk);
      }
    }
    if (uCirrus > 0.) {
      float ci = smoothstep(.5, .85, fbm(q * vec2(.5, 1.5) + vec2(uT * .004, 0.))) * uCirrus * smoothstep(0., .16, d.y);
      c = mix(c, mix(uHor, vec3(1.), .45) + uSunCol * pow(sd, 3.) * .5, ci * .8);
    }
  }
  return c;
}
vec3 haze(vec3 c, vec3 w){
  vec3 v = w - cameraPosition; float dist = length(v); vec3 d = v / dist;
  float f = 1. - exp(-dist * uHaze.x * exp(-max(w.y - uY0, 0.) * uHaze.y));
  return mix(c, skyBase(normalize(vec3(d.x, .03, d.z))), clamp(f, 0., 1.));
}
`;
const END = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
const VERT = /* glsl */`
attribute float aD; varying vec3 vW; varying vec3 vN; varying float vD; varying float vL;
void main(){
  mat4 m = modelMatrix;
  #ifdef USE_INSTANCING
  m = m * instanceMatrix;
  #endif
  vec4 w = m * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(m) * normal); vD = aD; vL = position.y;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const SOL = /* glsl */`
uniform vec3 uA, uB, uOmbre; uniform float uSnow, uNight, uSoft; uniform int uKind;
varying vec3 vW; varying vec3 vN; varying float vD;
void main(){
  vec3 N = normalize(vN), V = normalize(cameraPosition - vW);
  vec2 p = vW.xz; float h = vW.y - uY0, dist = length(vW - cameraPosition);
  float near = 1. - smoothstep(30., 150., dist);
  vec3 alb; float wrap = 0., spark = 0.;
  if (uKind == 0) {            // dunes : rides du vent, sable deux tons
    float a = (p.x * .9 + p.y * .38) * 5.2 + vn(p * .06) * 16.;
    float amp = .34 * near * (.35 + .65 * vn(p * .09 + 3.));
    N = normalize(N + vec3(.9, 0., .38) * cos(a) * amp);
    alb = mix(uA, uB, clamp(.2 + .6 * vn(p * .018) + .25 * N.y, 0., 1.)) * (1. + .1 * cos(a) * near);
  } else if (uKind == 1) {     // vallée : prairie, roche, forêt sombre, neige en altitude
    float slope = 1. - N.y, n = fbm(p * .11);
    N = normalize(N + (vec3(vn(p * .9), 0., vn(p * .9 + 7.)) - .5) * .3 * near + (vec3(vn(p * 5.), 0., vn(p * 5. + 3.)) - .5) * .28 * near);
    // Prairie : deux verts qui se mêlent en grandes nappes, grain d'herbe fin de près ; roche striée sur les pentes.
    vec3 herbe = mix(uA * vec3(.82, .95, .8), uA * vec3(1.18, 1.1, .8), fbm(p * .045 + 2.)) * (.86 + .14 * fbm(p * .45) + .16 * (vn(p * 3.3) - .5) + .14 * (vn(p * 12.) - .5) * near);
    vec3 roche = uB * (.62 + .3 * fbm(vec2(p.x * .3, h * .9 + p.y * .12)) + .2 * vn(p * 2.6) + .12 * (vn(p * 9.) - .5) * near);
    alb = mix(herbe, roche, smoothstep(.3, .6, slope));
    float wood = smoothstep(.42, .6, fbm(p * .3 + 4.)) * smoothstep(3., 9., h) * (1. - smoothstep(26., 48., h)) * (1. - smoothstep(.55, .85, slope));
    alb = mix(alb, vec3(.06, .13, .08) * (.7 + .6 * vn(p * 1.7)), wood);
    alb = mix(alb, vec3(.62, .58, .5) * (.75 + .5 * vn(p * 2.3)), (1. - smoothstep(4.6, 7.5, vD)));
    alb = mix(alb, vec3(.93, .95, 1.), smoothstep(uSnow - 6., uSnow + 10., h + 16. * n) * (1. - smoothstep(.55, .85, slope)));
  } else if (uKind == 2) {     // mer de nuages : matière douce, liseré de lumière
    float n = fbm(p * .16 + uT * .01);
    N = normalize(N + (vec3(vn(p * .5), .0, vn(p * .5 + 9.)) - .5) * .7);
    alb = mix(uA, uB, n); wrap = 1.;
  } else if (uKind == 3) {     // sol de forêt : mousse et aiguilles
    N = normalize(N + (vec3(vn(p * 4.), 0., vn(p * 4. + 3.)) - .5) * .3 * near);
    alb = mix(uA, uB, fbm(p * .12)) * (.84 + .14 * fbm(p * .6) + .14 * (vn(p * 3.7) - .5) + .14 * (vn(p * 13.) - .5) * near);
  } else {                     // neige : bleutée dans l'ombre, paillettes
    float n = fbm(p * .08);
    N = normalize(N + (vec3(vn(p * 1.3), 0., vn(p * 1.3 + 5.)) - .5) * .25 * near);
    alb = mix(uA, uB, clamp(.4 + .6 * N.y * n + .3, 0., 1.));
    float slope = 1. - N.y; alb = mix(alb, vec3(.16, .19, .27), smoothstep(.5, .8, slope));
    spark = smoothstep(.93, 1., vn(p * 9.)) * near * .25;
  }
  float ndl = dot(N, uSun);
  float diff = wrap > .5 ? pow(clamp(ndl * .5 + .5, 0., 1.), 1.7) : max(ndl, 0.);
  vec3 amb = mix(uOmbre, mix(uZen, uHor, .5), .5 + .5 * N.y) * .66;
  if (uNight > .5) amb += vec3(.04, .22, .16) * .3 * (.5 + .5 * N.y);
  vec3 col = alb * (uSunCol * diff * (uNight > .5 ? 1.35 : 1.6) + amb);
  if (wrap > .5) col += uSunCol * pow(1. - max(dot(N, V), 0.), 2.5) * .35 * max(dot(-V, uSun) * .5 + .5, 0.);
  vec3 H = normalize(V + uSun);
  col += uSunCol * spark * pow(max(dot(N, H), 0.), 8.) * 3.;
  gl_FragColor = vec4(haze(col, vW), 1.);
  ${END}
}`;

const EAU = /* glsl */`
uniform vec3 uDeep; uniform float uK, uV, uSwell;
varying vec3 vW;
float wh(vec2 q){ return fbm3(q * uK + vec2(uT * uV * .11, uT * uV * .07)) + .5 * fbm3(q * uK * 2.9 - vec2(uT * uV * .17, -uT * uV * .05)); }
void main(){
  vec2 p = vW.xz; vec3 V = normalize(cameraPosition - vW); float dist = length(vW - cameraPosition);
  float e = .1 + dist * .004, h0 = wh(p);
  float A = (uSwell > .5 ? .55 : .3) / (1. + dist * .01);
  vec3 N = normalize(vec3(-(wh(p + vec2(e, 0.)) - h0) / e * A, 1., -(wh(p + vec2(0., e)) - h0) / e * A));
  vec3 R = reflect(-V, N); R.y = abs(R.y) + .02; R = normalize(R);
  float F = .03 + .97 * pow(1. - max(dot(N, V), 0.), 5.);
  float sd = max(dot(R, uSun), 0.);
  vec3 refl = skyBase(R) + uSunCol * (pow(sd, 260.) * 7. + pow(sd, 30.) * .25);
  vec3 body = uDeep * (.55 + .9 * max(dot(N, uSun), 0.)) + uSunCol * uDeep * .4;
  gl_FragColor = vec4(haze(mix(body, refl, F), vW), 1.);
  ${END}
}`;

// Un sapin : une silhouette peinte par le shader sur un panneau qui fait face à
// la caméra. Pas de facettes : des étages de branches au bord irrégulier, le
// côté du soleil plus clair, le cœur et le dessous des étages dans l'ombre.
const ARBRE_V = /* glsl */`
varying vec3 vW; varying vec2 vUv; varying float vSeed;
void main(){
  mat4 m = modelMatrix * instanceMatrix;
  vec3 c = m[3].xyz; float sy = length(m[1].xyz), sx = length(m[0].xyz);
  vec3 toCam = cameraPosition - c; vec3 right = normalize(vec3(toCam.z, 0., -toCam.x));
  vec3 w = c + right * position.x * sx * .66 + vec3(0., 1., 0.) * position.y * sy;
  vW = w; vUv = vec2(position.x + .5, position.y); vSeed = fract(c.x * .37 + c.z * .113);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
}`;
const ARBRE = /* glsl */`
varying vec3 vW; varying vec2 vUv; varying float vSeed;
void main(){
  float y = vUv.y, x = (vUv.x - .5) * 2., ax = abs(x);
  float lay = 6. + floor(vSeed * 5.), saw = fract(y * lay + vSeed * 3.);
  float n = vn(vec2(x * 7. + vSeed * 31., y * 46.)), n2 = vn(vec2(x * 23. - vSeed * 9., y * 120.));
  float w = pow(max(1. - y, 0.), .82) * (.5 + .5 * (1. - saw) * (1. - saw)) * .96;
  w += ((n - .5) * .22 + (n2 - .5) * .1) * (1. - y * .6);
  float a = smoothstep(w + .035, w - .035, ax) * smoothstep(.05, .09, y);
  float trunk = (1. - smoothstep(.035, .06, ax)) * (1. - smoothstep(.1, .13, y));
  a = max(a, trunk);
  if (a < .04) discard;
  vec3 camR = normalize(vec3(cameraPosition.z - vW.z, 0., -(cameraPosition.x - vW.x)));
  float side = dot(camR, uSun) * x, core = 1. - clamp(ax / max(w, .05), 0., 1.);
  float lit = clamp(.3 + .55 * side + .45 * (1. - saw) - .3 * core + (n - .5) * .7 + (n2 - .5) * .35 + .2 * y, 0., 1.);
  vec3 alb = mix(vec3(.014, .034, .028), vec3(.07, .135, .062), lit) * (.8 + .45 * vSeed);
  alb = mix(alb, vec3(.065, .048, .034), step(a - trunk, .02) * trunk);
  float diff = clamp(.5 + .5 * side + .2 * y, 0., 1.);
  vec3 col = alb * (uSunCol * diff * 1.45 + mix(uZen, uHor, .5) * .45);
  gl_FragColor = vec4(haze(col, vW), a);
  ${END}
}`;

const CIEL = /* glsl */`
varying vec3 vDir;
void main(){ gl_FragColor = vec4(skyFull(normalize(vDir)), 1.); ${END} }`;

export function createMondeGL(renderer) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.4, 6000);
  const U = {
    uZen: { value: new THREE.Vector3() }, uHor: { value: new THREE.Vector3() }, uBas: { value: new THREE.Vector3() },
    uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Vector3(1, 1, 1) },
    uGlow: { value: 1 }, uCirrus: { value: 0 }, uStars: { value: 0 }, uAurora: { value: 0 }, uMoon: { value: 0 }, uT: { value: 0 }, uY0: { value: 0 },
    uHaze: { value: new THREE.Vector2(0.004, 0.02) },
    uA: { value: new THREE.Vector3() }, uB: { value: new THREE.Vector3() }, uOmbre: { value: new THREE.Vector3() },
    uSnow: { value: 50 }, uNight: { value: 0 }, uSoft: { value: 0 }, uKind: { value: 0 },
    uDeep: { value: new THREE.Vector3() }, uK: { value: 0.3 }, uV: { value: 0.6 }, uSwell: { value: 0 },
  };
  const mat = (fragment, extra) => new THREE.ShaderMaterial({ uniforms: U, vertexShader: VERT, fragmentShader: SKY + fragment, ...extra });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({
    uniforms: U, side: THREE.BackSide, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.); }',
    fragmentShader: SKY + CIEL,
  }));
  sky.renderOrder = -10; sky.frustumCulled = false; sky.scale.setScalar(3000);
  const solMat = mat(SOL), eauMat = mat(EAU);
  const arbreMat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: ARBRE_V, fragmentShader: SKY + ARBRE, alphaToCoverage: true, side: THREE.DoubleSide });
  const eauGeo = new THREE.PlaneGeometry(1, 1, 1, 1); eauGeo.rotateX(-Math.PI / 2);
  eauGeo.setAttribute('aD', new THREE.BufferAttribute(new Float32Array(4), 1));
  const eau = new THREE.Mesh(eauGeo, eauMat); eau.scale.setScalar(9000); eau.frustumCulled = false;
  scene.add(sky, eau);
  let sol = null, arbres = null, cle = '';

  // Un sapin : un panneau de hauteur 1, pied à l'origine (la silhouette vient du shader).
  const fir = (() => {
    const g = new THREE.PlaneGeometry(1, 1); g.translate(0, 0.5, 0);
    return g;
  })();

  /** Prépare le paysage `key` le long du fil `pts` (une fois par page). */
  function set(key, pts, id) {
    if (cle === key + ':' + id) return;
    cle = key + ':' + id;
    const M = MONDES[key], T = terrain(key, pts);
    if (sol) { scene.remove(sol); sol.geometry.dispose(); sol = null; }
    if (arbres) { scene.remove(arbres); arbres.dispose(); arbres = null; }
    const c = M.ciel;
    U.uZen.value.set(...c.zen); U.uHor.value.set(...c.hor); U.uBas.value.set(...c.bas); U.uSun.value.set(...c.sun); U.uSunCol.value.set(...c.sunCol);
    U.uGlow.value = c.glow; U.uCirrus.value = c.cirrus || 0; U.uStars.value = c.etoiles ? 1 : 0; U.uAurora.value = c.aurore ? 1 : 0; U.uMoon.value = c.lune ? 1 : 0;
    U.uHaze.value.set(M.brume[0], M.brume[1]); U.uY0.value = T.y0;
    eau.visible = Boolean(M.eau);
    if (M.eau) { eau.position.y = T.eau; U.uDeep.value.set(...M.eau.deep); U.uK.value = M.eau.k; U.uV.value = M.eau.v; U.uSwell.value = M.eau.houle ? 1 : 0; }
    if (M.relief) {
      const s = M.sol;
      U.uA.value.set(...s.a); U.uB.value.set(...s.b); U.uOmbre.value.set(...s.ombre);
      U.uSnow.value = s.neige == null ? 1e6 : s.neige; U.uNight.value = s.nuit ? 1 : 0; U.uSoft.value = s.doux ? 1 : 0;
      U.uKind.value = { dunes: 0, vallee: 1, nuages: 2, foret: 3, neige: 4 }[M.relief];
      // Grille : des rangs tous les 2,5 le long de z (au-delà des deux bouts du
      // fil, pour l'horizon), des colonnes serrées près du fil et larges au loin.
      const NC = 201, cols = [];
      for (let j = 0; j < NC; j++) { const u = (j / (NC - 1)) * 2 - 1; cols.push(Math.sign(u) * (Math.abs(u) * 60 + Math.pow(Math.abs(u), 3) * 330)); }
      const zA = T.z0 + 140, zB = T.z1 - 760, step = 2.5, NR = Math.ceil((zA - zB) / step) + 1;
      const pos = new Float32Array(NR * NC * 3), aD = new Float32Array(NR * NC), idx = new Uint32Array((NR - 1) * (NC - 1) * 6);
      let k = 0, q = 0;
      for (let i = 0; i < NR; i++) {
        const z = zA - i * step, cx = T.cx(z);
        for (let j = 0; j < NC; j++) {
          const x = cx + cols[j];
          pos[k * 3] = x; pos[k * 3 + 1] = T.land(x, z); pos[k * 3 + 2] = z; aD[k] = Math.abs(cols[j]); k++;
          if (i && j) { const a = (i - 1) * NC + j - 1, b = a + 1, c2 = a + NC, d = c2 + 1; idx[q++] = a; idx[q++] = b; idx[q++] = c2; idx[q++] = b; idx[q++] = d; idx[q++] = c2; }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aD', new THREE.BufferAttribute(aD, 1));
      g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeVertexNormals();
      sol = new THREE.Mesh(g, solMat); sol.frustumCulled = false; scene.add(sol);
      if (M.arbres) {
        let seed = 7 + (id | 0);
        const r = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
        const N = M.arbres === 2 ? 5200 : 9000, dmin = 15, m4 = new THREE.Matrix4(), e = new THREE.Euler(), qt = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
        arbres = new THREE.InstancedMesh(fir, arbreMat, N); arbres.frustumCulled = false;
        for (let i = 0; i < N; i++) {
          const z = zA - 60 - r() * (zA - zB - 420), d = (r() < 0.5 ? -1 : 1) * (dmin + Math.pow(r(), 1.6) * 200), x = T.cx(z) + d;
          let hgt = (3.4 + r() * 3.6) * (1 + Math.min(1, Math.abs(d) / 120) * 0.6);
          const y = T.land(x, z);
          // Dans la vallée : pas d'arbres dans l'eau, sur la prairie du bord ni au-dessus de la limite des arbres.
          if (M.arbres === 2 && (y - T.y0 > 44 || y - T.y0 < 1.2 || r() < 0.35)) hgt = 0;
          e.set(0, r() * 6.28, 0); qt.setFromEuler(e); v.set(x, y - 0.15, z); sc.set(hgt * (0.85 + r() * 0.3), hgt, hgt * (0.85 + r() * 0.3));
          m4.compose(v, qt, sc); arbres.setMatrixAt(i, m4);
        }
        scene.add(arbres);
      }
    }
  }

  /** st : { W, H, cam:{C,L,Up}, fovY, t, shift:[ox, oy] } */
  function render(st) {
    const cv = renderer.domElement;
    if (cv.width !== st.W || cv.height !== st.H) renderer.setSize(st.W, st.H, false);
    camera.fov = st.fovY; camera.aspect = st.W / st.H;
    camera.setViewOffset(st.W, st.H, -st.shift[0], -st.shift[1], st.W, st.H);
    camera.position.set(...st.cam.C); camera.up.set(...st.cam.Up); camera.lookAt(...st.cam.L);
    sky.position.copy(camera.position); eau.position.x = camera.position.x; eau.position.z = camera.position.z;
    U.uT.value = st.t;
    renderer.render(scene, camera);
    return cv;
  }
  return { set, render };
}
