/**
 * Publication via Metricool.
 *
 * GET  : dit si l'envoi est configuré (sans rien révéler des secrets).
 * POST : { code, url, text } — url est la vidéo déjà déposée sur Vercel Blob.
 *        Crée une publication Metricool, publiée automatiquement deux minutes
 *        plus tard sur les réseaux de METRICOOL_NETWORKS (tiktok par défaut).
 *
 * Variables : METRICOOL_USER_TOKEN, METRICOOL_USER_ID, METRICOOL_BLOG_ID,
 * JOUR_CODE ; facultatives METRICOOL_NETWORKS (« tiktok,instagram »),
 * METRICOOL_TIMEZONE (Europe/Paris).
 */
import { codeValide, json } from './_auth.js';

const API = 'https://app.metricool.com/api';
const env = (k) => (process.env[k] || '').trim();

const reseaux = () => (env('METRICOOL_NETWORKS') || 'tiktok')
  .split(',').map((s) => s.trim().toLowerCase()).filter((s) => ['tiktok', 'instagram', 'youtube', 'facebook'].includes(s));

const configure = () => Boolean(env('METRICOOL_USER_TOKEN') && env('METRICOOL_USER_ID') && env('METRICOOL_BLOG_ID') && env('JOUR_CODE') && env('BLOB_READ_WRITE_TOKEN'));

/** Heure locale « YYYY-MM-DDTHH:mm:ss » dans le fuseau donné. */
function heureLocale(date, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}

export function GET() {
  return json(200, { configured: configure(), networks: reseaux() });
}

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return json(400, { error: 'Requête illisible.' }); }
  if (!codeValide(body.code)) return json(401, { error: 'Code d’accès incorrect.' });
  if (!configure()) return json(503, { error: 'Metricool n’est pas encore configuré sur le serveur.' });

  const url = String(body.url || '');
  const host = (() => { try { return new URL(url).hostname; } catch { return ''; } })();
  if (!host.endsWith('.public.blob.vercel-storage.com')) return json(400, { error: 'Vidéo introuvable.' });

  // TikTok via l'API ne garde pas les retours à la ligne.
  const text = String(body.text || '').replace(/\s*\n+\s*/g, ' ').slice(0, 2000);
  const timezone = env('METRICOOL_TIMEZONE') || 'Europe/Paris';
  const networks = reseaux();
  if (!networks.length) return json(500, { error: 'Aucun réseau valide dans METRICOOL_NETWORKS.' });

  const post = {
    publicationDate: { dateTime: heureLocale(new Date(Date.now() + 2 * 60 * 1000), timezone), timezone },
    text,
    providers: networks.map((network) => ({ network })),
    media: [url],
    saveExternalMediaFiles: true,
    autoPublish: true,
    draft: false,
    shortener: false,
    descendants: [],
    firstCommentText: '',
    smartLinkData: { ids: [] },
  };
  if (networks.includes('tiktok')) {
    post.tiktokData = {
      privacyOption: 'PUBLIC_TO_EVERYONE', disableComment: false, disableDuet: false, disableStitch: false,
      commercialContentThirdParty: false, commercialContentOwnBrand: false, title: '', autoAddMusic: false, photoCoverIndex: 0,
    };
  }
  if (networks.includes('instagram')) post.instagramData = { autoPublish: true, type: 'REEL', showReelOnFeed: true };
  if (networks.includes('youtube')) post.youtubeData = { title: text.slice(0, 95), type: 'SHORT', privacy: 'PUBLIC', madeForKids: false };

  const qs = new URLSearchParams({ blogId: env('METRICOOL_BLOG_ID'), userId: env('METRICOOL_USER_ID') });
  let res, data;
  try {
    res = await fetch(`${API}/v2/scheduler/posts?${qs}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Mc-Auth': env('METRICOOL_USER_TOKEN') },
      body: JSON.stringify(post),
    });
    data = await res.json().catch(() => null);
  } catch {
    return json(502, { error: 'Metricool injoignable. Vérifie dans Metricool avant de renvoyer.' });
  }
  if (!res.ok) {
    const detail = data && (data.detail || data.message || data.error);
    return json(502, { error: `Metricool a refusé la publication (HTTP ${res.status})${detail ? ' : ' + String(detail).slice(0, 200) : ''}.` });
  }
  const created = data && (data.data || data);
  return json(200, { ok: true, id: created && created.id, networks, when: post.publicationDate });
}
