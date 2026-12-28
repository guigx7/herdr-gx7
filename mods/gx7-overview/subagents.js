// The subagents of each Claude session, from the notes Claude Code keeps beside
// its transcript: <session>/subagents/agent-<id>.meta.json, one small file each.
// Read only while the overview shows. Other agents keep nothing alike.

import { exec, shared } from "herdr";

const MOST = 60; // newest per session
const QUIET = 10 * 60000; // an unfinished one this long silent was cut off

// For each transcript: "S<path>", then per subagent its id, when it last
// spoke, when it began, the tool it used last, and its note. One
// perl for them all: a process per file took a second for a busy session.
const READ = String.raw`
for my $file (@ARGV) {
  print "S\t$file\n";
  (my $dir = $file) =~ s/\.jsonl$//;
  $dir .= "/subagents";
  opendir(my $d, $dir) or next;
  my @all = map { [$_, (stat "$dir/$_.jsonl")[9] || (stat "$dir/$_.meta.json")[9] || 0] } map { /^(.+)\.meta\.json$/ ? $1 : () } readdir $d;
  @all = sort { $b->[1] <=> $a->[1] } @all;
  splice(@all, ${MOST}) if @all > ${MOST};
  # A fork's transcript opens with its parent's past, so its file's birth it is.
  my %born;
  if (@all && open(my $s, "-|", "/usr/bin/stat", "-f", "%B %N", map { "$dir/$_->[0].jsonl" } @all)) {
    while (<$s>) { $born{$2} = $1 if m{^(\d+) .*/(.+)\.jsonl$}; }
  }
  for (@all) {
    my ($name, $at) = @$_;
    open(my $m, "<", "$dir/$name.meta.json") or next;
    local $/;
    (my $note = <$m>) =~ s/[\n\t]//g;
    my ($since, $tool) = ($born{$name} || $at, "");
    if (open(my $log, "<", "$dir/$name.jsonl")) {
      # Its last message says when it ended: the file may be touched much later.
      my $size = -s $log;
      seek($log, $size > 60000 ? $size - 60000 : 0, 0);
      my $end = <$log>;
      my $last = rindex($end, '"timestamp":"');
      if ($last >= 0 && substr($end, $last, 40) =~ /(\d+)-(\d+)-(\d+)T(\d+):(\d+):(\d+)/) { $at = timegm($6, $5, $4, $3, $2 - 1, $1); }
      if ($note !~ /"finished":true/) { $tool = $1 while $end =~ /"type":"tool_use","id":"[^"]*","name":"([^"]*)"/g; }
    }
    print "A\t$name\t$at $since\t$tool\t$note\n";
  }
}`;

// address -> [{ id, parent, name, type, model, state, at, since, tool }]
export async function readSubagents() {
  const files = shared("gx7.transcripts") ?? {};
  const list = Object.entries(files);
  if (!list.length) return new Map();
  const r = await exec("perl", ["-MTime::Local=timegm", "-e", READ, ...list.map(([, file]) => file)], { timeout: 10000 });
  if (r.code !== 0) return new Map();
  const by = new Map();
  let own = null;
  for (const line of r.stdout.split("\n")) {
    const [kind, first, times, tool, ...note] = line.split("\t");
    if (kind === "S") by.set(first, own = []);
    if (kind !== "A" || !own) continue;
    try {
      const meta = JSON.parse(note.join("\t"));
      const [at, since] = times.split(" ").map((s) => Number(s) * 1000);
      const state = meta.finished ? "finished" : Date.now() - at < QUIET ? "running" : "stopped";
      own.push({ id: first.replace(/^agent-/, ""), parent: meta.parentAgentId?.replace(/^agent-/, "") ?? null, name: meta.description || meta.name || meta.agentType || "Subagent",
        type: meta.agentType ?? "", model: meta.model && meta.model !== "inherit" ? meta.model : null, state, at, since, tool: tool || null });
    } catch {}
  }
  return new Map(list.map(([address, file]) => [address, (by.get(file) ?? []).sort((a, b) => b.at - a.at)]));
}
