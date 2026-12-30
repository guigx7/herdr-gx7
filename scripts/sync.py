#!/usr/bin/env python3
"""Copies GX7 from the running Herdr home into this repo, without anything personal.

    python3 scripts/sync.py            # ~/.config/herdr-app -> repo

The layouts are live files: Herdr writes the open terminals and the session's
colour into them, so those go back to neutral here. Then every text file is
checked against scripts/private.txt (yours, not committed): one hit stops the sync.
"""
import json, os, pathlib, shutil, sys

HOME = pathlib.Path(os.environ.get("HERDR_APP_HOME", "~/.config/herdr-app")).expanduser()
REPO = pathlib.Path(__file__).resolve().parent.parent
SKIP = shutil.ignore_patterns("gpui-kit.d.ts", "jsconfig.json", "__pycache__", ".DS_Store")
LAYOUTS = ["gx7", "gx7-darkblood"]
CLAUDE = pathlib.Path("~/.claude/mods-pessoais").expanduser()  # the Claude Code mods


def neutral(node):
    if node.get("id") == "term-body":
        node["children"] = []
    if node.get("id") == "term-panel":
        node.update(hidden=True, size={"px": 260})
        node["focus"]["border"]["color"] = "solid"
    if node.get("id") == "main-stack":
        node.update(active="work")
        node.pop("hidden", None)
    if node.get("id") == "work":
        node["content"]["pane"]["focus"]["color"] = "solid"
    if node.get("id") == "panel":
        node["size"] = {"px": 300}
    if node.get("id") == "sidebar":
        node["size"] = {"px": 288}
    for child in node.get("children", []):
        neutral(child)


def main():
    for name in ("mods", "layouts", "themes"):
        shutil.rmtree(REPO / name, ignore_errors=True)
        (REPO / name).mkdir()
    for mod in sorted((HOME / "mods").glob("gx7-*")):
        shutil.copytree(mod, REPO / "mods" / mod.name, ignore=SKIP)
    keys = json.loads((HOME / "keys.json").read_text())
    ours = {}
    for name in LAYOUTS:
        layout = json.loads((HOME / "layouts" / f"{name}.json").read_text())
        neutral(layout)
        if "gradient" in str(layout.get("background")):
            layout["background"] = "#00000000"
        (REPO / "layouts" / f"{name}.json").write_text(json.dumps(layout, indent=2, ensure_ascii=False) + "\n")
        shutil.copy(HOME / "layouts" / f"{name}.svg", REPO / "layouts")
        shutil.copy(HOME / "themes" / f"{name}.json", REPO / "themes")
        ours[f"layout:{name}"] = keys[f"layout:{name}"]
    (REPO / "keys.json").write_text(json.dumps(ours, indent=2, ensure_ascii=False) + "\n")

    if CLAUDE.is_dir():
        shutil.rmtree(REPO / "claude", ignore_errors=True)
        # "types" under .claude-plugin is written by Claude Code on each machine.
        made = lambda folder, names: [n for n in names if n == ".DS_Store" or (n == "types" and folder.endswith(".claude-plugin"))]
        shutil.copytree(CLAUDE, REPO / "claude", ignore=made)

    private = REPO / "scripts" / "private.txt"
    words = [w.strip().lower() for w in private.read_text().splitlines() if w.strip()] if private.exists() else []
    words.append(str(pathlib.Path.home()).lower())
    hits = []
    for file in REPO.rglob("*"):
        if ".git" in file.parts or not file.is_file() or file == private:
            continue
        try:
            text = file.read_text().lower()
        except UnicodeDecodeError:
            continue
        hits += [f"{file.relative_to(REPO)}: {w}" for w in words if w in text]
    if hits:
        sys.exit("Private words found, nothing should be committed:\n  " + "\n  ".join(hits))
    print("synced,", sum(1 for f in (REPO / "mods").rglob("*") if f.is_file()), "mod files, no private words")


if __name__ == "__main__":
    main()
