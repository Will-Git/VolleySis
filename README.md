# VolleySis

Analyse de matchs de volley à partir de la vidéo, dans le navigateur.

- **La vidéo reste sur ton ordinateur.** Le navigateur la lit directement, même si elle pèse plusieurs gigaoctets.
- **Ton équipe :** service, réception, passe, attaque, bloc et défense, joueuse par joueuse et set par set.
- **L'adversaire :** départ et arrivée de chaque service et de chaque attaque sur un terrain, avec le type de frappe.
- **Un chiffre, des images :** un clic sur une statistique rejoue les passages concernés.
- **Un lien pour les joueuses :** il regroupe les matchs publiés de l'équipe. Chacune choisit son nom pour voir ses statistiques et ses extraits, ou regarde celles de toute l'équipe. Un code d'accès est possible, et l'analyse de l'adversaire n'y figure jamais.
- **Un lien par match,** si tu préfères : statistiques seules, ou avec des extraits.
- **Des extraits légers :** ils sont découpés sur ton ordinateur. Seuls ces extraits sont envoyés au serveur, et ils peuvent s'effacer après un délai.
- **Un compte par entraîneur,** sur invitation. Chacun ne voit que ses matchs.

## Navigateur

Une version récente de Chrome ou d'Edge est conseillée. La découpe des extraits demande WebCodecs et une adresse en `https` (ou `localhost`). Les vidéos MP4 en H.264 passent partout ; le HEVC des téléphones dépend de l'ordinateur.

## Saisie

| Touche | Effet |
| --- | --- |
| Chiffres | Numéro de la joueuse, puis résultat une fois le geste choisi |
| `S` `R` `P` `A` `B` `D` | Service, réception, passe, attaque, bloc, défense |
| `F` `V` | Faute adverse, point adverse |
| `E` | Changer d'équipe |
| `Espace`, `←` `→` | Lecture ou pause, 3 secondes en arrière ou en avant (10 avec `Maj`) |
| `C` | Changement : `7` `C` `12` fait entrer la 12 pour la 7 |
| `Échap`, `Ctrl` + `Z` | Abandonner la saisie, annuler la dernière action |

`7` `A` `4` note un point de la 7 en attaque. L'action garde le moment de la première touche.

Pour l'adversaire, un clic sur le terrain suffit pour commencer : depuis la ligne de fond c'est un service, plus près du filet une attaque.

Un match peut avoir une seule vidéo, ou une par set. Le set se lit dans le nom du fichier (« set 2 »), sinon les vidéos se suivent dans l'ordre.

Le score se déduit des actions. Deux actions qui donnent un point à moins de 8 secondes d'écart, sans service entre elles, comptent pour le même échange.

## Installer sur un serveur

Il faut un serveur Linux avec Docker, et un nom de domaine dont l'enregistrement A pointe vers lui.

```sh
cp .env.exemple .env      # puis indique ton domaine dans .env
docker compose up -d --build
docker compose logs volleysis
```

Le journal affiche un lien, valable 7 jours, pour créer le premier compte. Ce compte est administrateur : il invite les autres entraîneurs depuis la page d'accueil.

**Mettre à jour :** `git pull && docker compose up -d --build`

**Sauvegarder** les matchs, les comptes et les extraits partagés :

```sh
docker compose exec -T volleysis tar czf - -C /donnees . > volleysis-$(date +%F).tar.gz
```

## Développer

Node.js 22.18 ou plus récent.

```sh
npm install
npm run serveur           # API sur le port 3000
npm run dev               # interface, avec rechargement automatique
npm test
npm run build && npm run test:parcours -- une-video.mp4
npm run build:essai       # un seul fichier HTML, sans serveur ni partage
```

- `src/lib` : modèle de données, statistiques, saisie au clavier et découpe vidéo, sans interface.
- `src/composants`, `src/ecrans` : interface React.
- `server` : API Express. Les données sont des fichiers JSON, un dossier par compte.

## Contribuer et licence

Les propositions passent par une pull request.

VolleySis est distribué sous licence [AGPL-3.0](LICENSE). Si tu mets en ligne une version modifiée, tu dois en proposer le code source à ses utilisateurs : pense à adapter le lien dans `src/composants/CodeSource.tsx`.

La découpe vidéo utilise [Mediabunny](https://mediabunny.dev) (MPL-2.0).
