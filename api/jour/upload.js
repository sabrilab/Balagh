/**
 * Jeton d'envoi direct vers Vercel Blob.
 *
 * La vidéo d'une page récitée pèse plusieurs dizaines de Mo : elle ne peut pas
 * transiter par une fonction (limite de 4,5 Mo par requête). Le navigateur
 * l'envoie donc directement au stockage, avec un jeton que cette route ne
 * délivre qu'à qui présente le bon code d'accès.
 */
import { handleUpload } from '@vercel/blob/client';
import { codeValide, json } from './_auth.js';

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return json(400, { error: 'Requête illisible.' }); }
  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        if (!codeValide(clientPayload)) throw new Error('Code d’accès incorrect.');
        if (!/^jour\/[\w.-]+\.(mp4|webm|mov)$/.test(pathname)) throw new Error('Nom de fichier refusé.');
        return {
          allowedContentTypes: ['video/mp4', 'video/webm', 'video/quicktime'],
          maximumSizeInBytes: 500 * 1024 * 1024,
          addRandomSuffix: true,
        };
      },
    });
    return json(200, result);
  } catch (err) {
    const msg = err && err.message ? err.message : 'Envoi refusé.';
    return json(msg.includes('Code') ? 401 : 400, { error: msg });
  }
}
