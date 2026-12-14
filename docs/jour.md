# Une page par jour

Application à part, servie sur **`/jour`**. On l'ouvre sur l'iPad, elle propose
la page du mushaf du jour (jour 1 = page 1, le 14 décembre 2026), on récite, et
la vidéo verticale 1080×1920 part vers Metricool.

## Déroulé

1. La page du jour s'affiche ; les flèches permettent d'en choisir une autre.
2. « Enregistrer la page » : la couverture (sourate, numéro de page) s'affiche
   pendant l'isti'âdha. On touche l'écran à la fin de chaque verset : la vidéo
   passe au suivant. La basmala a sa propre carte en début de sourate.
3. « Terminer » : aperçu, légende modifiable, puis
   - **Envoyer** : la vidéo va sur Vercel Blob, puis Metricool la publie deux
     minutes plus tard sur les réseaux configurés ;
   - **Partager ou enregistrer** : feuille de partage iOS (Photos, TikTok, app
     Metricool…), sans serveur.

La vidéo est fabriquée pendant la récitation : le canvas affiché est l'image
enregistrée (`captureStream` + micro brut, sans traitement), donc aucun rendu
après coup. Les versets de plus de 60 mots sont découpés en parties, après un
signe de pause, et sans traduction.

## Mise en route sur Vercel

| Variable | Rôle |
|---|---|
| `JOUR_CODE` | code d'accès demandé une fois par l'appareil ; sans lui, personne ne peut publier sur tes comptes |
| `BLOB_READ_WRITE_TOKEN` | posé automatiquement en reliant un magasin Vercel Blob au projet |
| `METRICOOL_USER_TOKEN` | Metricool › Paramètres du compte › API (plan Advanced ou Custom) |
| `METRICOOL_USER_ID`, `METRICOOL_BLOG_ID` | identifiants du compte et de la marque |
| `METRICOOL_NETWORKS` | facultatif, `tiktok` par défaut ; ex. `tiktok,instagram,youtube` |
| `METRICOOL_TIMEZONE` | facultatif, `Europe/Paris` par défaut |

`GET /api/jour/envoyer` indique si tout est configuré, sans rien révéler.
