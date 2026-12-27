# Packaging KontentManager

## 1. Application .app + DMG (sur le Dock / Applications)

Le `.app` est **auto-contenu** (Python + dependances embarques par pyinstaller). Il utilise ffmpeg /
exiftool du systeme via `app/core/binaries.py` (resolution /opt/homebrew puis PATH). Pour un build
portable vers une machine vierge, lancer d'abord `scripts/fetch_bins.sh` pour bundler ffmpeg/ffprobe (exiftool reste une etape manuelle).

`scripts/build_macos.sh` enchaine tout. En detail :

```bash
cd frontend && npm run build && cd ..            # produit frontend/dist
.venv/bin/pyinstaller packaging/KontentManager.spec --noconfirm \
    --distpath dist-app --workpath build-app
codesign --force --deep -s - dist-app/KontentManager.app
# DMG :
mkdir -p dist-app/dmg-staging
cp -R dist-app/KontentManager.app dist-app/dmg-staging/
ln -s /Applications dist-app/dmg-staging/Applications
hdiutil create -volname KontentManager -srcfolder dist-app/dmg-staging -ov -format UDZO \
    dist-app/KontentManager.dmg
rm -rf dist-app/dmg-staging
```

Produit : `dist-app/KontentManager.app` (~86 Mo) et `dist-app/KontentManager.dmg` (~42 Mo).

### Installation

1. Ouvrir le `.dmg`, **glisser KontentManager dans Applications** (le raccourci est dans le DMG).
2. Lancer depuis Applications (ou le glisser dans le Dock). Au 1er lancement, ad-hoc signe :
   **clic droit > Ouvrir** une fois (Gatekeeper).
3. Au 1er branchement d'une carte, macOS demande l'acces aux **volumes amovibles** : accepter.

### Pieges resolus (notes d'ingenierie)

- **TCC / Documents** : un `.app` (ou un venv) situe sous `~/Documents` est bloque au lancement
  Finder (`Operation not permitted`). D'ou le build auto-contenu installe dans `/Applications`, hors
  dossier protege. Le lanceur leger (`scripts/make_launcher_app.sh`) ne marche QUE si on accorde
  l'acces Documents/Disque complet a l'app.
- **Fork-bomb** : sans `multiprocessing.freeze_support()` dans `main.py`, chaque process enfant
  (spawn) re-execute `main()` et bombe l'app au lancement. Corrige.
- **Frontend introuvable** : en gel, `frontend/dist` vit sous `sys._MEIPASS`, pas le repo. `main.py`
  resout via `_MEIPASS`.
- Signature ad-hoc seulement (pas de notarisation). Build sur python3.12 ou 3.13.

## 2. Ouverture automatique au branchement d'une carte / disque

```bash
scripts/install_autoopen.sh              # installe le LaunchAgent (par utilisateur, sans root)
scripts/install_autoopen.sh --uninstall  # retire
```

Mecanisme : un LaunchAgent `StartOnMount` declenche un wrapper a chaque montage de volume ; le wrapper
ouvre KontentManager seulement si un volume non-systeme est present. L'app etant mono-instance, un
re-`open` ne fait que ramener la fenetre au premier plan. Requiert que l'app soit installee dans
/Applications (pour `open -a KontentManager`).

## 3. Lancement en developpement (pour tester)

```bash
scripts/dev.sh
```

Demarre Vite (5173) + backend (port fixe `KM_DEV_PORT`, defaut 8770, proxifie par Vite) + la fenetre
pywebview. C'est le mode utilise pour le test conjoint.
