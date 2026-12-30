// The folders the person has worked in, newest first: Claude Code's list of
// projects, Zed's recent workspaces, and what was opened here. All read on this
// computer; a source that isn't there just adds nothing.

import { exec, home, readTextFile, shared } from "herdr";

export const OPENED = "gx7.opened"; // folder -> when, opened from this list
export const HIDDEN = "gx7.opened.hidden"; // folders taken off the list

const ZED = "Library/Application Support/Zed/db/0-stable/db.sqlite";
// Checkouts and scratch folders come and go: they aren't projects.
const PASSING = /\/(\.claude\/worktrees|\.worktrees|_WORKTREES|worktrees)(\/|$)|^\/(private\/)?(tmp|var)(\/|$)/;

async function fromClaude() {
  const file = JSON.parse(await readTextFile(`${home()}/.claude.json`));
  return Object.keys(file.projects ?? {});
}

async function fromZed() {
  const r = await exec("sqlite3", ["-json", `file:${encodeURI(`${home()}/${ZED}`)}?mode=ro`,
    "select paths, strftime('%s', timestamp) as at from workspaces where remote_connection_id is null and paths is not null order by timestamp desc limit 100"], { timeout: 5000 });
  if (r.code !== 0 || !r.stdout.trim()) return [];
  return JSON.parse(r.stdout).flatMap((row) => row.paths.split("\n").filter(Boolean).map((path) => [path, Number(row.at) * 1000]));
}

// Which of these are folders, and when Claude last had a session in each: it
// keeps them under the path with every other sign turned into a dash.
const LOOK = `
for dir; do
  [ -d "$dir" ] || continue
  own="$HOME/.claude/projects/$(printf %s "$dir" | LC_ALL=C sed 's/[^A-Za-z0-9]/-/g')"
  printf '%s\\t%s\\n' "$(stat -f %m "$own" 2>/dev/null || stat -c %Y "$own" 2>/dev/null || echo 0)" "$dir"
done`;

export async function recentFolders() {
  const [claude, zed] = await Promise.all([fromClaude().catch(() => []), fromZed().catch(() => [])]);
  const at = new Map(claude.map((path) => [path, 0]));
  const seen = (path, when) => at.set(path, Math.max(at.get(path) ?? 0, when));
  for (const [path, when] of [...zed, ...Object.entries(shared(OPENED) ?? {})]) seen(path, when);
  const hidden = new Set(shared(HIDDEN) ?? []);
  const wanted = [...at.keys()].filter((path) => path.startsWith("/") && path !== home() && !PASSING.test(path) && !hidden.has(path));
  if (!wanted.length) return [];
  const r = await exec("sh", ["-c", LOOK, "gx7-folders", ...wanted], { timeout: 10000 });
  return r.stdout.split("\n").filter(Boolean).map((line) => {
    const cut = line.indexOf("\t"), path = line.slice(cut + 1);
    return { path, at: Math.max(at.get(path) ?? 0, Number(line.slice(0, cut)) * 1000) };
  }).sort((a, b) => b.at - a.at);
}
