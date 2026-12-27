# Changelog

Toutes les évolutions notables de ce projet sont documentées ici.
Format inspiré de [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/).

## [Non publié]

### Ajouté

- Deuxième copie vérifiée sur un autre disque, à l'import ou depuis un projet. Elle reprend là où elle
  s'est arrêtée et ne peut pas abîmer la première.
- « Contrôler les fichiers » (un projet ou toute la bibliothèque) : relit chaque fichier et ses copies, et distingue un fichier abîmé, un
  fichier disparu et un disque simplement débranché.
- « Réparer » : ramène un fichier abîmé ou disparu depuis sa deuxième copie, vérifiée avant. La version
  abîmée est gardée à côté, en `.abime`.
- Accueil : le trajet de tes rushes en un dessin, et la prochaine chose utile à faire.
- Étapes d'import visibles, choix des disques avec leur espace libre, couvertures de projet en images.
- Historique de tous les imports ; recherche globale (Cmd K) dans les projets, supports et pages.
- Thème clair, sombre ou celui du Mac. Notification macOS à la fin d'un long travail (désactivable).
- Le Mac ne s'endort plus pendant une copie, un contrôle ou une compression.
- « Exporter le manifeste » : manifeste ASC MHL v2 (lisible par les outils de post-production) et
  relevé CSV, écrits dans le dossier du projet.
- Import en arrière-plan : on peut changer de page, l'avancement et le résultat restent visibles.
- Raison explicite quand un import s'arrête (support débranché, destination perdue, disque plein).
- « Libérer le support » en deux temps : seuls les originaux dont la copie est relue en entier sont effacés, et
  seulement si la deuxième copie demandée est complète.
- Compression : progression, annulation, nom du fichier et message d'erreur, pause de la file.
- Projets : archiver, réactiver, corbeille et restauration sont maintenant des actions distinctes.
- Tri manuel accessible depuis la navigation ; librairie paginée avec recherche.
- Tests frontend (vitest), tests API et tests des outils média.

### Modifié

- Nouvelle interface aux couleurs de la charte Sentinel House : navigation en haut, IBM Plex, détails
  techniques derrière « Voir plus », contrastes mesurés dans les deux thèmes.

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
