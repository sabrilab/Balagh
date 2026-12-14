# Une page par jour

Application à part, servie sur **`/jour`**. On l'ouvre sur l'iPad, elle propose
la page du mushaf du jour (jour 1 = page 1, le 14 décembre 2026), on récite, et
la vidéo verticale 1080×1920 part vers Metricool.

## La page du mushaf

Par défaut, la vidéo montre **la vraie page du mushaf de Médine** (édition
QPC V1, Hafs 'an 'Asim) : mêmes 15 lignes, mêmes coupures, mêmes glyphes que
l'imprimé, dessinés avec les polices par page du Complexe du Roi Fahd. Toucher
l'écran surligne en or le verset en cours. Le mode « Verset par verset » reste
disponible, avec la traduction.

Les mises en page et polices viennent de `zonetecde/mushaf-layout` (branche
v2, tiré de Quran.com) via `node tools/fetch-mushaf.mjs`, et sont versionnées
dans `data/mushaf/`. Les 604 pages commencent exactement aux versets du corpus
Tanzil (vérifié page par page) et couvrent les 6 236 versets. Les polices
restent la propriété du Complexe du Roi Fahd et sont copiées sans modification.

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
