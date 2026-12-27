# Changelog

Toutes les évolutions notables de ce projet sont documentées ici.
Format inspiré de [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/).

## [Non publié]

### Ajouté

- Import en arrière-plan : on peut changer de page, l'avancement et le résultat restent visibles.
- Raison explicite quand un import s'arrête (support débranché, destination perdue, disque plein).
- « Libérer le support » en deux temps : seuls les originaux dont la copie est revérifiée sont effacés.
- Compression : progression, annulation, nom du fichier et message d'erreur, pause de la file.
- Projets : archiver, réactiver, corbeille et restauration sont maintenant des actions distinctes.
- Tri manuel accessible depuis la barre latérale ; librairie paginée avec recherche.
- Tests frontend (vitest), tests API et tests des outils média.

### Corrigé

- Deux cartes importées en parallèle ne peuvent plus écraser un fichier de même nom.
- Un fichier copié garde sa date ; un doublon effacé du disque est réimporté au lieu d'être ignoré.
- La protection des codecs de tournage (ProRes, DNx) fonctionne réellement (lecture par ffprobe).
- Les annexes (SRT, XML, LRV) suivent leur vidéo lors d'un déplacement entre projets.
- Les sauvegardes de la base sont atomiques et ne bloquent plus le démarrage.
- Le build macOS reconstruit toujours l'interface et ne dépend plus de `bundled_bins`.

### Sécurité

- Le serveur local refuse les requêtes venant d'autres pages web (Host et Origin vérifiés) ; CSP ajoutée.
- Dépendances frontend mises à jour (Vite 7, Vitest 4) : 0 vulnérabilité connue.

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
