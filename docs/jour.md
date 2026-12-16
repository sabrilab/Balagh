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

## Traduction et suivi de la voix

Au-dessus de la page, une ligne discrète donne la traduction française
(Hamidullah) du verset en cours ; elle se coupe à trois lignes.

Pendant l'enregistrement, la reconnaissance vocale du système (`ar-SA`)
transcrit la récitation. Chaque mot entendu est rapproché, après
normalisation (voyelles, formes d'alif, tâ' marbûta), des mots attendus de la
page, dans une fenêtre de 7 mots en avant : le mot attendu passe à 60 % de
ressemblance, un saut de mots exige 84 % (« الرجيم » de l'isti'âdha ne fait
pas sauter au « الرحيم » de la basmala). Le verset en cours passe en or, le
mot récité s'illumine. La transcription ne fait que déplacer le surlignage :
le texte affiché est toujours celui du mushaf. Toucher l'écran reste possible
et recale le suivi au début du verset.

## Version relief 3D (pour les réseaux)

À la fin d'un enregistrement en affichage Page, l'app fabrique une seconde
vidéo où chaque mot est en relief : les contours vectoriels des polices QPC
(lus dans le navigateur avec fontkit) sont extrudés avec un biseau
(Three.js, `src/jour/relief.mjs`, chargé seulement à ce moment-là). Les mots
sortent de l'ardoise au début ; le mot récité se remplit d'or de droite à
gauche, s'allume et monte hors de la page.

Pendant l'enregistrement, l'app note une chronologie (temps, verset en cours,
position de la voix). La version relief la rejoue en temps réel sur le son de
la vidéo (décodé avec `decodeAudioData`) : la fabrication dure donc autant que
la récitation. La caméra suit la récitation : elle cadre le mot en cours,
change de plan (large, proche, rasant, ligne) à chaque pause de la voix ou
après 6 à 12 s, accélère avec le rythme et respire avec le volume. Les plans
et leurs angles sont tirés d'une graine propre à chaque vidéo. Traduction et
référence restent à plat par-dessus. On choisit ensuite la version à partager
(Page ou Relief 3D).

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

## Mode « En vol »

Troisième affichage, à côté de Page et Verset. Les mots de la page (glyphes QPC V1)
sont extrudés en 3D (`src/jour/vol-gl.mjs`, three.js + fontkit) et posés sur une des
20 trajectoires du tableau « Le verset en vol » (`src/jour/vol.mjs`). La caméra avance
avec le curseur du suivi de la voix : le mot récité se pose sur la ligne d'or (1/φ de
la hauteur) et les six mots suivants sont déjà visibles devant. Le rendu est dessiné
dans le canvas de la vidéo, donc enregistré tel quel. Avant l'enregistrement, un vol
de démonstration tourne en boucle.

- Trajectoire : « auto » alterne les trajectoires gardées selon la page, ou une au
  choix dans la bibliothèque de styles (mémorisé). Le fil de lumière se coupe dans
  les réglages.
- Caméra : attachée au fil (moyenne des repères autour du point de lecture), jamais
  au monde ; son lissage se raidit avec la vitesse, et un saut de plus de 30 unités
  coupe avec un fondu. Elle ne peut donc pas passer derrière les lettres.
- Banc d'essai : `node tools/vol-bench.mjs` fait voler chaque trajectoire hors écran
  (options `N`, `PACE`, `JUMP=1`) et mesure le mot lu : à l'endroit, droit, de face,
  taille, dans le cadre. Une trajectoire n'entre dans `VOL_OK` (`jour.js`) que si
  tout est à 0 % avec `along`, `up` > 0,8 et `face` > 0,4. Retirées : 8, 10, 14, 15, 19.
- Sans suivi de la voix (ou s'il se tait plus de 2,5 s), le vol avance au rythme du
  niveau du micro. Si le micro est coupé pendant que la reconnaissance vocale
  tourne (iPad), elle est arrêtée : le son passe avant.
- Terre et Lune : cartes NASA (via les exemples de three.js) dans `data/space/`,
  copiées vers `/assets/space/`.
- Les volumes des mots se fabriquent à la demande, un par image, autour de la voix,
  et ceux qui sont loin derrière sont libérés.
- Sans WebGL : les mots restent à plat, en perspective.

### Mondes

Le vol se joue dans un monde, choisi dans la bibliothèque de styles (`monde` mémorisé) :
Univers (le décor d'origine), Désert, Rivière et montagnes, Océan, Ciel, Forêt, Neige.

- `src/jour/vol-monde.mjs` : la définition de chaque monde (ciel, brume, relief, eau,
  lumière, matière des lettres, couleur du fil) et le relief, calculé sans WebGL pour
  que le banc d'essai vérifie la garde au sol (`MONDE=desert node tools/vol-bench.mjs`,
  colonne `sol` : elle doit rester au-dessus de 1,2).
- `src/jour/vol-monde-gl.mjs` : le rendu (dôme de ciel, relief le long du fil, eau,
  sapins). Une seule fonction de ciel sert au dôme, à la brume et aux reflets de l'eau.
- Les paysages ne se volent qu'avec les trajectoires « couloir » (n° 21 à 25), qui
  avancent vers -z à altitude constante : le relief et la rivière suivent le fil.
- Les lettres gardent une lumière de face indépendante du soleil du paysage, pour
  rester lisibles à contre-jour ; le décalage de cadrage passe par l'optique
  (`setViewOffset`) pour que lettres et décor ne glissent pas l'un sur l'autre.
- Attention au sens des triangles du relief et aux `smoothstep` à bornes inversées
  (résultat indéfini en GLSL) : les deux ont déjà fait disparaître le décor.

### Trajectoire au hasard et traînée

L'application n'offre plus de choix de trajectoire : `hasard(alea, TOTAL, plat)` dans
`vol.mjs` en tire une à chaque page et après chaque vidéo. Le fil avance vers -z en
ondulant ; ses longueurs d'onde se suivent en rapport φ et ses amplitudes en φ³, et
l'amplitude est bornée pour que le virage le plus serré garde un rayon de 16. La caméra
se tient en avant de la voix et regarde vers l'arrière : le mot lu est devant, les mots
récités restent en or et s'éloignent derrière lui (ils ne s'effacent plus). Banc
d'essai : `ALEA=200 MONDE=vallee JUMP=1 node tools/vol-bench.mjs`.

### Suivi de la voix à l'écoute

`src/jour/ecoute.mjs` suit la récitation sans reconnaissance vocale. Le micro
dit quand la voix porte : on avance dans le texte à une cadence en « temps »
(brève 1, longue 2, madd 3) et chaque pause recale la position sur une fin de
verset ou un signe d'arrêt. Plusieurs hypothèses (position, cadence) courent
en parallèle et chaque pause les départage ; une pause longue pèse pour une fin
de verset. La cadence apprise est gardée (`jour:cadence`). La reconnaissance
vocale n'est plus qu'un renfort, décoché par défaut (`jour:reco`).
`node tools/ecoute-sim.mjs` rejoue des récitations simulées et donne l'écart.

### Atelier après l'enregistrement

La récitation enregistrée (le son et sa chronologie `timeline`) est la base
fixe. Sur l'écran « Après », on choisit un style (page ou un des mondes) et un
filtre de voix (`REGL` : Clarté, Chaleur, Studio, Mosquée), on écoute douze
secondes du filtre, puis `generate()` rejoue la récitation en temps réel dans
le style choisi et l'enregistre. Chaque combinaison générée est gardée dans
`gens` pour comparer ; l'original reste toujours disponible. La version
« relief » n'est plus proposée.

### Passe de réalisme (décembre)

- Caméra de la trajectoire au hasard presque de face (`avant` ≈ 0,55 à 0,75 × `side`) : on lit d'abord. Le cadrage garde entiers le mot d'avant, le mot lu et le suivant, et recule (zoom jusqu'à 2,8) si le groupe est large.
- L'opacité de chaque mot est lissée dans le temps (`w.al`) et un mot n'apparaît qu'une fois son volume fabriqué ; les volumes de toute la suite sont fabriqués d'avance.
- Sapins : panneaux face caméra, silhouette et ombrage peints par le shader (`ARBRE_V`, `ARBRE`), bords adoucis par `alphaToCoverage`. Le paysage est composé sur fond noir pour que ces bords ne laissent rien transparaître.
- Prairie, roche et sol de forêt : détail à plusieurs échelles ; maillage du relief à 201 colonnes.
