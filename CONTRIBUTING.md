# Contribuer à KontentManager

Merci de votre intérêt ! Ce projet est local-first et open source, et toute contribution réfléchie
est la bienvenue.

## Principes du projet (non négociables)

Avant d'ouvrir une PR, gardez en tête l'ADN du projet :

- **100% local, zéro réseau par défaut.** Aucune dépendance cloud, aucune télémétrie, aucun analytics,
  aucun crash-reporting tiers. Tout flux réseau doit être derrière un flag explicite, désactivé par
  défaut (comme l'upload cloud opt-in).
- **Pas de compte, pas d'auto-update.** L'app s'ouvre et fonctionne.
- **Sécurité des données** : toute écriture de fichier utilisateur passe par une copie atomique
  vérifiée par hash. Pas de suppression sans confirmation explicite. Dédup par hash, jamais par nom.
- **Bind strict `127.0.0.1`** sur un port aléatoire.

## Mise en route

```bash
git clone https://github.com/soclosesociety/kontentmanager.git
cd kontentmanager
./scripts/dev.sh        # venv + deps, Vite + backend + fenêtre pywebview
```

Prérequis : macOS, Python 3.12+ (3.13 OK), Node 18+, `brew install ffmpeg exiftool`.

## Avant de pousser

Tout doit passer :

```bash
.venv/bin/ruff check backend            # lint
.venv/bin/mypy backend/app              # types stricts (0 erreur attendu)
.venv/bin/python -m pytest backend/tests -q
cd frontend && npx tsc --noEmit && npm run build
```

- Backend : Python 3.12, type hints stricts (pas de `Any` injustifié), commentaires uniquement pour
  le « pourquoi » non évident.
- Frontend : TypeScript strict, pas de `any` implicite. Pas de fichier `.js`/`.jsx` dans `src/`.
- Pas d'em dash dans le code, les commentaires ou la doc.
- Commits conventionnels : `feat:`, `fix:`, `refactor:`, `chore:`, `docs:`, `test:`, `perf:`.

## Ouvrir une issue ou une PR

- Décrivez le problème ou la fonctionnalité clairement (utilisez les templates).
- Une PR = un sujet. Ajoutez/mettez à jour les tests quand c'est pertinent.
- Pour un changement d'architecture, expliquez les alternatives écartées dans la description.

## Code de conduite

Ce projet suit le [Contributor Covenant](CODE_OF_CONDUCT.md). En participant, vous acceptez de le
respecter.
