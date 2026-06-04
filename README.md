<div align="center">

<img src="docs/logo.svg" width="96" height="96" alt="KontentManager" />

# KontentManager

**Ingestion locale, simple et rapide, de vos rushes photo / vidéo / audio depuis cartes SD, USB et SSD.**

100% local · zéro réseau par défaut · zéro télémétrie · macOS

[![CI](https://github.com/soclosesociety/kontentmanager/actions/workflows/ci.yml/badge.svg)](https://github.com/soclosesociety/kontentmanager/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-8B5CF6.svg)](LICENSE)
![Platform](https://img.shields.io/badge/platform-macOS%2013%2B-06B6D4)
![Python](https://img.shields.io/badge/python-3.12%2B-3B82F6)

</div>

---

## Pourquoi

Quand vous rentrez de tournage, décharger les cartes est une corvée fragile : copies non vérifiées,
doublons, fichiers éparpillés, et la peur de tout perdre. KontentManager fait ce travail
proprement, **sans cloud et sans compte** : branchez un support, parcourez son contenu, choisissez
ce que vous importez et vers quel projet / disque, et laissez l'app copier **avec vérification par
hash** et dédup automatique.

> Conçu pour les créateurs qui jonglent entre plusieurs caméras et projets et veulent un offload
> rapide, lisible et sûr — entièrement sur leur Mac.

## Télécharger

La dernière application macOS est sur la page
[**Releases**](https://github.com/SoCloseSociety/kontentmanager/releases) (`KontentManager.dmg`).

1. Ouvrez le `.dmg`, glissez **KontentManager** dans Applications.
2. Premier lancement (signature ad-hoc, non notarisée) : **clic droit → Ouvrir**.
3. Au premier branchement d'une carte, acceptez l'accès aux **volumes amovibles**.

> Prérequis pour les vignettes vidéo, la lecture des métadonnées et la compression :
> `brew install ffmpeg exiftool`. La navigation et l'import fonctionnent sans.

## Captures

**Tableau de bord** — chaque support connecté, son contenu en un coup d'œil :

![Dashboard](docs/screenshots/02-dashboard.png)

| Supports | Compression H.265 |
|---|---|
| ![Supports](docs/screenshots/01-supports.png) | ![Compression](docs/screenshots/03-compression.png) |

## Fonctionnalités

- **Détection automatique des supports** (DiskArbitration) — même une carte déjà insérée au lancement.
- **Hub Parcourir** par support : vue **Galerie** (vignettes générées à la volée, avant import) et vue
  **Fichiers** en colonnes (navigation dossiers/sous-dossiers façon Finder).
- **Visionnage avant import** : photos, vidéos (lecture + seek), audio — directement depuis la carte.
- **Import ciblé ou en masse** : sélectionnez des fichiers ou des dossiers entiers, tout passe par une
  seule barre d'import.
- **Copie atomique vérifiée** : écriture en `.kmtmp`, hash source/destination en parallèle, double
  relecture, renommage atomique. Rollback de groupe pour garder un clip et ses sidecars ensemble.
- **Déduplication par hash** (jamais par nom) — les fichiers déjà importés sont signalés.
- **Arbre de destination lisible** : `Client / Projet / AAAA-MM-JJ / Appareil`, interne ou disque
  externe (compatible exFAT).
- **Disque de sauvegarde par projet** : enregistrez un disque dur, il est reconnu par UUID et
  auto-sélectionné quand vous le branchez.
- **Détection projet intelligente** (mapping carte → projet, scoring caméra / dates / GPS).
- **Reconnaissance matériel** : Sony, Insta360 (`.insv`/`.insp`), DJI + télémétrie `.SRT`, GoPro,
  iPhone, FPV.
- **Compression H.265 opt-in** (non destructive, throttling thermique) avec presets par appareil.
- **Tri manuel** : réassignez physiquement des fichiers d'un projet à l'autre.
- **Cloud optionnel** via [rclone](https://rclone.org) (Google Drive / Dropbox / MEGA), **éteint par
  défaut** : rien ne quitte la machine sans action explicite.

## Confidentialité

KontentManager est **local-first** par conception :

- Aucune requête réseau sortante par défaut. Le seul flux possible est l'upload cloud **opt-in** que
  vous activez et déclenchez vous-même.
- Aucune télémétrie, aucun analytics, aucun crash-reporting tiers.
- Aucun compte, aucune authentification, aucune dépendance cloud.
- Le serveur local écoute strictement sur `127.0.0.1`, port aléatoire au démarrage.
- Vos données restent dans `~/Library/Application Support/KontentManager/` et votre bibliothèque.

## Stack

| | |
|---|---|
| **Backend** | Python 3.12+, FastAPI, SQLAlchemy 2 (SQLite WAL), pyobjc, xxhash, exiftool, ffmpeg, rawpy, pillow-heif |
| **Frontend** | React 19 + TypeScript strict, Vite, Tailwind v4, TanStack Query, framer-motion |
| **Desktop** | pywebview (fenêtre native), packagé en `.app` via PyInstaller |

L'UI est servie par le backend FastAPI et affichée dans une fenêtre pywebview : pas d'Electron, une
empreinte légère.

## Démarrage (développement)

Prérequis : macOS, Python 3.12+ (3.13 supporté), Node 18+, et `ffmpeg` + `exiftool`
(`brew install ffmpeg exiftool`).

```bash
git clone https://github.com/soclosesociety/kontentmanager.git
cd kontentmanager
./scripts/dev.sh        # venv + deps, Vite (5173), backend (8770), fenêtre pywebview
```

## Construire l'application (.app + .dmg)

```bash
./scripts/build_macos.sh
# -> dist-app/KontentManager.app  et  dist-app/KontentManager.dmg
```

Ouvrez le `.dmg`, glissez **KontentManager** dans Applications. Signature ad-hoc (non notarisée) : au
premier lancement, clic droit → Ouvrir. Voir [packaging/README.md](packaging/README.md) pour les
détails et l'ouverture automatique au branchement.

## Qualité

```bash
.venv/bin/python -m pytest backend/tests -q   # tests
.venv/bin/ruff check backend                  # lint
.venv/bin/mypy backend/app                     # types (strict, 0 erreur)
cd frontend && npx tsc --noEmit                # types frontend
```

## Contribuer

Les contributions sont les bienvenues — voir [CONTRIBUTING.md](CONTRIBUTING.md) et le
[code de conduite](CODE_OF_CONDUCT.md).

## Licence

[MIT](LICENSE) © SoClose Society.
