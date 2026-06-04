# Changelog

Toutes les évolutions notables de ce projet sont documentées ici.
Format inspiré de [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/).

## [0.1.0] - 2026-06-04

Première version publique.

### Ajouté

- Détection automatique des supports (DiskArbitration), même pour une carte déjà insérée au lancement.
- Hub « Parcourir » par support : vue Galerie (vignettes avant import) et vue Fichiers en colonnes.
- Visionnage avant import (photo / vidéo avec seek / audio) directement depuis la carte.
- Import ciblé ou en masse via une sélection unique (fichiers ou dossiers entiers).
- Copie atomique vérifiée par hash, déduplication, rollback de groupe pour les sidecars.
- Arbre de destination lisible et universel ; disque de sauvegarde par projet (reconnu par UUID).
- Détection projet (mapping carte → projet, scoring caméra / dates / GPS).
- Reconnaissance matériel : Sony, Insta360, DJI (+ télémétrie SRT), GoPro, iPhone, FPV.
- Compression H.265 opt-in non destructive avec presets par appareil.
- Tri manuel avec réassignation physique entre projets.
- Cloud optionnel via rclone (Google Drive / Dropbox / MEGA), éteint par défaut.
- Packaging macOS `.app` + `.dmg`, ouverture automatique au branchement (LaunchAgent).

### Qualité

- Backend type-safe (mypy strict, 0 erreur), lint propre, suite de tests, frontend TypeScript strict.
