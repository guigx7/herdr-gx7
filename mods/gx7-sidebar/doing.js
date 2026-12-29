// What each working Claude is doing right now, from the end of its transcript:
// the tool it called last, whether that has answered, and its subagents.

import { exec } from "herdr";

const RECENT = 6000; // a tool that just answered still shows this long
const HOUR = 3600000;

// For each transcript: the tool running (the first of those called together that
// hasn't answered) or else the last one, when it was called and answered, how many subagents wrote in the last 30 s, and the command.
const READ = String.raw`
for my $file (@ARGV) {
  my ($tool, $at, $end, $command, @open) = ("", "", "", "");
  if (open(my $log, "<", $file)) {
    my $size = -s $log;
    seek($log, $size > 400000 ? $size - 400000 : 0, 0);
    while (<$log>) {
      next unless /^\{/;
      my $when = /"timestamp":"([^"]*)"/ ? $1 : "";
      if (index($_, '"type":"assistant"') >= 0) {
        while (/"type":"tool_use","id":"([^"]*)","name":"([^"]*)"(?:,"input":\{"command":"((?:[^"\\]|\\.){0,300}))?/g) { push @open, [$1, $2, $3 // "", $when]; }
      } elsif (index($_, '"origin":{"kind":"human"}') >= 0) { @open = (); }
      elsif (@open && index($_, '"tool_use_id":"') >= 0) {
        for my $one (@open) { ($tool, $command, $at, $end) = (@$one[1, 2, 3], $when) if index($_, qq("tool_use_id":"$one->[0]")) >= 0; }
        my $line = $_;
        @open = grep { index($line, qq("tool_use_id":"$_->[0]")) < 0 } @open;
      }
    }
    ($tool, $command, $at, $end) = (@{$open[0]}[1, 2, 3], "") if @open;
  }
  (my $dir = $file) =~ s/\.jsonl$//;
  my $subs = 0;
  if (opendir(my $d, "$dir/subagents")) { $subs = grep { /^agent-.*\.jsonl$/ && time - ((stat "$dir/subagents/$_")[9] || 0) < 30 } readdir $d; }
  $command =~ s/[\t\n]/ /g;
  print join("\t", $file, $tool, $at, $end, $subs, $command), "\n";
}`;

// The scene for a tool. A shell command that only looks is looking.
export function sceneOf(tool, command = "") {
  if (tool === "Bash") {
    const first = command.replace(/\\[nt]/g, " ").replace(/^\s*(?:cd\s+(?:\\"[^"]*\\"|[^\s;&]+)\s*(?:;|&&)\s*)+/, "").replace(/^(?:command|sudo)\s+/, "");
    if (/^(rg|grep|find|fd|ls|eza|tree|which)\b/.test(first)) return "search";
    if (/^(cat|bat|head|tail|less|sed -n|jq|wc)\b/.test(first)) return "read";
    return "command";
  }
  if (/^(Agent|Task|SendMessage|Workflow)$/.test(tool)) return "team";
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool)) return "edit";
  if (/^(Read|Skill|NotebookRead|ReadMcp\w*)$/.test(tool)) return "read";
  if (/^(Grep|Glob|LS|LSP|WebSearch|WebFetch|ToolSearch)$/.test(tool)) return "search";
  if (/^(TodoWrite|Task(Create|Update|List|Get)|EnterPlanMode|ExitPlanMode)$/.test(tool)) return "think";
  const action = tool.startsWith("mcp__") ? tool.split("__").pop() : "";
  if (/^(search|find|list|get|query|fetch|read)(_|$)/.test(action)) return "search";
  if (/^(create|update|edit|write|add|apply|comment|publish)(_|$)/.test(action)) return "edit";
  return "command";
}

// `seen` is a line of READ, or nothing when the transcript isn't known.
export function working(seen, now) {
  if (!seen?.tool) return seen?.subs ? "team" : "think";
  const scene = sceneOf(seen.tool, seen.command);
  if (!seen.end) return scene;
  if (seen.subs) return "team";
  return now - seen.end < RECENT ? scene : "think";
}

export function scene(status, since, now, acting) {
  if (status === "working") return acting ?? "think";
  if (status === "blocked") return "ask";
  if (status === "done") return "done";
  return since && now - since > HOUR ? "sleep" : "idle";
}

export class Doing {
  constructor() {
    this.scenes = new Map(); // address -> scene
  }

  // `files`: address -> transcript, of the working ones. True when one changed.
  async look(files) {
    const list = Object.entries(files);
    let changed = false;
    for (const address of [...this.scenes.keys()]) if (!files[address]) this.scenes.delete(address);
    if (!list.length) return false;
    const r = await exec("perl", ["-e", READ, ...list.map(([, file]) => file)], { timeout: 5000 });
    if (r.code !== 0) return false;
    const by = new Map(r.stdout.split("\n").filter(Boolean).map((line) => {
      const [file, tool, at, end, subs, ...command] = line.split("\t");
      return [file, { tool, at: Date.parse(at) || 0, end: Date.parse(end) || 0, subs: Number(subs), command: command.join(" ") }];
    }));
    for (const [address, file] of list) {
      const next = working(by.get(file), Date.now());
      if (this.scenes.get(address) !== next) { this.scenes.set(address, next); changed = true; }
    }
    return changed;
  }

  of(address) {
    return this.scenes.get(address);
  }
}
