// Where each GitHub repo lives on this computer, and whether it knows the
// /pr-review command. Looked for in the open projects, then in the folders the
// person has worked in; a folder chosen by hand wins.

import { exec, shared } from "herdr";
import { recentFolders } from "./folders.js";

export const CHOSEN = "gx7.reviews.folders"; // "owner/name" -> folder

// One line for each remote of each main checkout: folder, has the command, url.
const LOOK = `
for dir; do
  top=$(git -C "$dir" rev-parse --show-toplevel 2>/dev/null) || continue
  [ -d "$top/.git" ] || continue
  has=0
  for at in "$top/.claude" "$HOME/.claude"; do
    if [ -f "$at/skills/pr-review/SKILL.md" ] || [ -f "$at/commands/pr-review.md" ]; then has=1; fi
  done
  git -C "$top" config --get-regexp '^remote\\..*\\.url$' | while read -r _ url; do printf '%s\\t%s\\t%s\\n' "$has" "$url" "$top"; done
done`;

// "owner/name" out of any way to write a remote.
export const repoOf = (url) => url.trim().replace(/\/+$/, "").replace(/\.git$/, "").match(/[:/]([^/:]+\/[^/]+)$/)?.[1].toLowerCase() ?? null;

export function parse(text) {
  const found = new Map();
  for (const line of text.split("\n").filter(Boolean)) {
    const [has, url, folder] = line.split("\t");
    const repo = repoOf(url);
    if (repo && !found.has(repo)) found.set(repo, { folder, ready: has === "1" });
  }
  return found;
}

export async function findRepos() {
  const open = (shared("gx7.projects") ?? []).filter((p) => !p.machine && p.top).map((p) => p.top);
  const recent = await recentFolders().catch(() => []);
  const chosen = Object.values(shared(CHOSEN) ?? {});
  const all = [...new Set([...chosen, ...open, ...recent.map((row) => row.path)])];
  if (!all.length) return new Map();
  return parse((await exec("sh", ["-c", LOOK, "gx7-repos", ...all], { timeout: 20000 })).stdout);
}
