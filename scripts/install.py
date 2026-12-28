#!/usr/bin/env python3
"""Installs GX7 into the Herdr app: python3 scripts/install.py

Copies the mods, layouts and themes, adds the layouts' own key sections, and
hands the alert sounds to GX7 unless you have picked your own.
Whatever it would replace is moved to ~/.config/herdr-app-backups first.
"""
import json, os, pathlib, shutil, time

HOME = pathlib.Path(os.environ.get("HERDR_APP_HOME", "~/.config/herdr-app")).expanduser()
REPO = pathlib.Path(__file__).resolve().parent.parent
BACKUP = HOME.parent / "herdr-app-backups" / time.strftime("before-gx7-%Y%m%d-%H%M%S")

for kind in ("mods", "layouts", "themes"):
    (HOME / kind).mkdir(parents=True, exist_ok=True)
    for source in sorted((REPO / kind).iterdir()):
        target = HOME / kind / source.name
        if target.exists():
            (BACKUP / kind).mkdir(parents=True, exist_ok=True)
            shutil.move(target, BACKUP / kind / source.name)
        (shutil.copytree if source.is_dir() else shutil.copy)(source, target)

path = HOME / "keys.json"
keys = json.loads(path.read_text()) if path.exists() else {}
if path.exists():
    BACKUP.mkdir(parents=True, exist_ok=True)
    shutil.copy(path, BACKUP)
for section, bindings in json.loads((REPO / "keys.json").read_text()).items():
    keys[section] = {**bindings, **keys.get(section, {})}  # your own keys win
path.write_text(json.dumps(keys, indent=2, ensure_ascii=False) + "\n")
path = HOME / "settings.json"
settings = json.loads(path.read_text()) if path.exists() else {}
sounds = settings.setdefault("sounds", {})
if "done" not in sounds and "blocked" not in sounds:
    if path.exists():
        BACKUP.mkdir(parents=True, exist_ok=True)
        shutil.copy(path, BACKUP)
    sounds["done"] = sounds["blocked"] = "mods/gx7-status/sounds/silence.mp3"
    path.write_text(json.dumps(settings, indent=2, ensure_ascii=False) + "\n")
print(f"Installed. Previous files, if any: {BACKUP}\nNow run: herdr-app do layout.switch '{{\"name\":\"gx7-darkblood\"}}'")
