/**
 * Télécharge la mise en page du mushaf de Médine (édition QPC V1, 1405 H,
 * Hafs 'an 'Asim) : 604 pages de 15 lignes, chaque mot avec son glyphe, et
 * les polices par page du Complexe du Roi Fahd qui les dessinent.
 *
 * Source : github.com/zonetecde/mushaf-layout (branche v2), elle-même tirée
 * de Quran.com. Les polices restent la propriété du Complexe du Roi Fahd ;
 * elles sont copiées sans modification.
 *
 * Sortie (versionnée, pour que la compilation ne dépende d'aucun réseau) :
 *   data/mushaf/pages/NNN.json   — mise en page compacte
 *   data/mushaf/fonts/pNNN.woff2, bsml.ttf, surahs.ttf
 *
 * Format compact d'une page : { p, l: [ligne…] } où une ligne vaut
 *   { h: 3 }                      en-tête de sourate
 *   { b: "glyphes" }              basmala (police bsml)
 *   { w: [["glyphe", s, a], …] }  mots, de droite à gauche
 */
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'https://raw.githubusercontent.com/zonetecde/mushaf-layout/v2';
const OUT = join(ROOT, 'data', 'mushaf');
const pad = (n) => String(n).padStart(3, '0');
const exists = (p) => stat(p).then(() => true, () => false);

async function get(url, kind) {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return kind === 'json' ? await r.json() : Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (i === 3) throw new Error(`${url} : ${e.message}`);
      await new Promise((res) => setTimeout(res, 800 * (i + 1)));
    }
  }
}

function compact(page) {
  const l = page.lines.map((line) => {
    if (line.type === 'surah-header') return { h: Number(line.surah) };
    if (line.type === 'basmala') return { b: line.qpcV1 };
    return { w: line.words.map((w) => { const [s, a] = w.location.split(':').map(Number); return [w.qpcV1, s, a]; }) };
  });
  return { p: page.page, l };
}

await mkdir(join(OUT, 'pages'), { recursive: true });
await mkdir(join(OUT, 'fonts'), { recursive: true });

const pages = Array.from({ length: 604 }, (_, i) => i + 1);
let done = 0;
async function worker() {
  while (pages.length) {
    const p = pages.shift();
    const jp = join(OUT, 'pages', `${pad(p)}.json`), fp = join(OUT, 'fonts', `p${pad(p)}.woff2`);
    if (!(await exists(jp))) await writeFile(jp, JSON.stringify(compact(await get(`${BASE}/mushaf/QPC1/page-${pad(p)}.json`, 'json'))));
    if (!(await exists(fp))) await writeFile(fp, await get(`${BASE}/fonts/QPC1/p${pad(p)}.woff2`));
    if (++done % 100 === 0) console.log(`${done} / 604`);
  }
}
await Promise.all(Array.from({ length: 8 }, worker));
await writeFile(join(OUT, 'fonts', 'bsml.ttf'), await get(`${BASE}/fonts/QPC1/QPC1BSML.ttf`));
await writeFile(join(OUT, 'fonts', 'surahs.ttf'), await get(`${BASE}/fonts/Surahs.ttf`));
console.log('Mushaf QPC V1 : 604 pages et leurs polices.');
