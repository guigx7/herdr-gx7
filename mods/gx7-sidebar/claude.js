// Keeps a session's colour here and Claude Code's own /color the same.
// Claude records its colour in the session's transcript: a colour already
// there wins, and a session without one is given ours by typing /color.
// Codex, Gemini and the others have no such command, so theirs stay here only.

import { agents, exec, hc, shared, setShared } from "herdr";

// As Claude Code draws them in its dark theme.
export const CLAUDE_COLORS = {
  red: "#f04747", blue: "#6a9bcc", green: "#16a34a", yellow: "#ca8a04",
  purple: "#857fbd", orange: "#d97757", pink: "#c7668a", cyan: "#0891b2",
};
const NAMES = Object.keys(CLAUDE_COLORS);
const nameOf = (color) => NAMES.find((name) => CLAUDE_COLORS[name] === color) ?? null;

// Local only: the transcripts live on the machine Claude runs on.
export const isClaude = (agent) => agent.app === "claude-code" && !agent.address.includes("/");

// One of Claude's colours: unused ones first, then the least used.
export function claudeColor(used) {
  const uses = (name) => used.filter((color) => color === CLAUDE_COLORS[name]).length;
  const least = Math.min(...NAMES.map(uses));
  const free = NAMES.filter((name) => uses(name) === least);
  return CLAUDE_COLORS[free[Math.floor(Math.random() * free.length)]];
}

// For each "pid file offset": the session's transcript, its size, the last
// colour written since, the pull requests linked since (the latest last) and
// when the person last wrote. Only the new end of a transcript is read (by
// perl: tail and grep take seconds on the long ones).
const READ = `
base="\${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
while [ $# -ge 3 ]; do
  pid=$1; file=$2; from=$3; shift 3
  sid=$(sed -n 's/.*"sessionId":"\\([^"]*\\)".*/\\1/p' "$base/sessions/$pid.json" 2>/dev/null | head -n 1)
  [ -n "$sid" ] || { printf '%s\\t\\t\\t0\\t\\t\\t\\n' "$pid"; continue; }
  case "$file" in */"$sid.jsonl") ;; *)
    from=0; file=$(find "$base/projects" -maxdepth 2 -name "$sid.jsonl" 2>/dev/null | head -n 1) ;;
  esac
  size=0; color=; prs=; wrote=
  if [ -n "$file" ] && [ -f "$file" ]; then
    size=$(($(wc -c < "$file")))
    if [ "$size" -gt "$from" ]; then
      new=$(perl -e 'open F, "<", $ARGV[0] or exit; seek F, $ARGV[1], 0; while (<F>) { print if /^\\{"type":"(?:agent-color|pr-link)"/ || (/^\\{/ && index($_, q("origin":{"kind":"human"})) >= 0) }' "$file" "$((from > 400 ? from - 400 : 0))")
      color=$(printf '%s\\n' "$new" | sed -n 's/.*"agentColor":"\\([a-z]*\\)".*/\\1/p' | tail -n 1)
      wrote=$(printf '%s\\n' "$new" | grep -F '"origin":{"kind":"human"}' | tail -n 1 | sed -n 's/.*"timestamp":"\\([^"]*\\)".*/\\1/p')
      prs=$(printf '%s\\n' "$new" | sed -n 's/.*"prUrl":"\\(https:[^" ]*\\)".*/\\1/p' | awk '{ last[$0] = NR } END { for (url in last) print last[url], url }' | sort -n | cut -d' ' -f2 | tr '\\n' ' ')
    fi
  fi
  printf '%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n' "$pid" "$sid" "$file" "$size" "$color" "$prs" "$wrote"
done`;

// The terminal's cursor under each Claude: "6 q" a bar, "5 q" a blinking bar,
// "2 q" the block. It is the escape any program may print on its own terminal.
const CURSOR = `
for pid; do
  tty=$(ps -o tty= -p "$pid" | tr -d ' ')
  case $tty in ttys*|pts/*) printf '\\033[6 q' > "/dev/$tty" ;; esac
done`;

export class ClaudeSync {
  constructor() {
    this.barred = new Set(); // "pid sid" already given the bar cursor
    this.seen = new Map(); // address -> { pid, sid, file, size, color, prs, wrote }
  }

  // One look at every Claude session. Returns the colours to show, by tab.
  async look(colors) {
    const list = agents().filter(isClaude);
    const live = new Set(list.map((agent) => agent.address));
    for (const address of [...this.seen.keys()]) if (!live.has(address)) this.seen.delete(address);
    for (const agent of list) {
      if (this.seen.get(agent.address)?.pid) continue;
      const r = await hc(["get", agent.address, "--json"]);
      const pid = r.code === 0 ? JSON.parse(r.stdout).foreground?.pid : null;
      if (pid) this.seen.set(agent.address, { pid: String(pid), sid: "", file: "", size: 0, color: "", prs: [], wrote: 0 });
    }
    if (!this.seen.size) return {};
    const args = [...this.seen.values()].flatMap((s) => [s.pid, s.file, String(s.size)]);
    const r = await exec("sh", ["-c", READ, "gx7-claude", ...args], { timeout: 10000 });
    if (r.code !== 0) return {};
    const found = new Map(r.stdout.split("\n").filter(Boolean).map((line) => {
      const [pid, sid, file, size, color, prs, wrote] = line.split("\t");
      return [pid, { pid, sid, file, size: Number(size), color, prs: (prs ?? "").split(" ").filter(Boolean), wrote: Date.parse(wrote) || 0 }];
    }));
    const fresh = [...found.values()].filter((s) => s.sid && !this.barred.has(`${s.pid} ${s.sid}`));
    if (fresh.length) {
      for (const s of fresh) this.barred.add(`${s.pid} ${s.sid}`);
      await exec("sh", ["-c", CURSOR, "gx7-cursor", ...fresh.map((s) => s.pid)], { timeout: 5000 }).catch(() => null);
    }
    // Where each session's transcript is, for the overview's subagents.
    const files = Object.fromEntries(list.map((agent) => [agent.address, found.get(this.seen.get(agent.address)?.pid)?.file]).filter(([, file]) => file));
    if (JSON.stringify(shared("gx7.transcripts") ?? {}) !== JSON.stringify(files)) setShared("gx7.transcripts", files);
    const changed = {};
    const tabs = new Set();
    const waiting = [];
    for (const agent of list) {
      const before = this.seen.get(agent.address);
      const now = before && found.get(before.pid);
      if (!now) continue;
      // Claude ended or restarted in this terminal: ask for its process again.
      if (!now.sid) { this.seen.delete(agent.address); continue; }
      if (!now.color && now.sid === before.sid) now.color = before.color;
      if (now.sid === before.sid) {
        now.prs = [...before.prs.filter((url) => !now.prs.includes(url)), ...now.prs];
        now.wrote ||= before.wrote;
      }
      this.seen.set(agent.address, now);
      // A split with two Claudes: the first one names the tab's colour.
      const lead = !tabs.has(agent.tab);
      tabs.add(agent.tab);
      if (CLAUDE_COLORS[now.color]) {
        if (lead && colors[agent.tab] !== CLAUDE_COLORS[now.color]) changed[agent.tab] = CLAUDE_COLORS[now.color];
      } else if (!now.color) {
        waiting.push([agent, now.sid]);
      }
      // "default" was the person's choice: leave Claude alone.
    }
    // Recorded colours are settled now: a session without one yields to them.
    for (const [agent, sid] of waiting) {
      const all = { ...colors, ...changed };
      const others = Object.keys(all).filter((tab) => tab !== agent.tab).map((tab) => all[tab]);
      if (!(shared("gx7.claude.given") ?? []).includes(sid) && others.includes(all[agent.tab])) {
        const free = claudeColor(others);
        if (!others.includes(free)) changed[agent.tab] = all[agent.tab] = free;
      }
      await this.give(agent, sid, nameOf(all[agent.tab]));
    }
    return changed;
  }

  // The pull requests of the session in a terminal, the current one last.
  prs(address) {
    return this.seen.get(address)?.prs ?? [];
  }

  // When the person last wrote in it (ms), 0 when that isn't known.
  wrote(address) {
    return this.seen.get(address)?.wrote ?? 0;
  }

  // Types /color once per session, only while Claude waits for input. `hc`
  // itself holds back while the person has a draft or a question is open.
  async give(agent, sid, name) {
    const given = shared("gx7.claude.given") ?? [];
    if (!name || given.includes(sid)) return;
    const now = agents().find((a) => a.address === agent.address);
    if (now?.status !== "idle" && now?.status !== "done") return;
    setShared("gx7.claude.given", [...given, sid].slice(-200));
    const r = await hc(["send", agent.address, `/color ${name}`]).catch(() => null);
    if (r?.code !== 0) setShared("gx7.claude.given", (shared("gx7.claude.given") ?? []).filter((id) => id !== sid));
  }
}
