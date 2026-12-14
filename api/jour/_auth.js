/**
 * Garde commun des routes « Une page par jour ».
 *
 * Ces routes publient sur les comptes de l'utilisateur : sans code d'accès,
 * n'importe qui connaissant l'adresse pourrait poster à sa place. Le code vit
 * dans la variable JOUR_CODE ; l'appareil le garde après la première saisie.
 */
import { timingSafeEqual, createHash } from 'node:crypto';

const digest = (s) => createHash('sha256').update(String(s)).digest();

export function codeValide(code) {
  const attendu = process.env.JOUR_CODE;
  if (!attendu || !code) return false;
  return timingSafeEqual(digest(code), digest(attendu));
}

export const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
