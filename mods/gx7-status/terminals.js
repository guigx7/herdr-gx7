// The terminal panel under the sessions, as in VS Code: each project has its
// own terminals, in groups (tabs) that split side by side. They are plain core
// terminals, outside any session, so they outlive the session on screen.
//
// Who does what: Terminals (one, in the status bar, always on screen) runs the
// commands and keeps the layout in step; TerminalBar draws the panel's header
// and only sends commands.

import { div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, panes, terminals, focused, exec, hc, home, layout, notify, openOverlay, readTextFile, run, shared, setShared, theme, window } from "herdr";

const I = (name) => `mods/workspace-chrome/${name}.svg`;
const KEY = "gx7.terminals"; // { sets: { <project>: { open, groups: [[address]], active } }, tall, px }
const HEIGHT = 260;
const MOST = 4; // side by side

export function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The project on screen, and the folder its agent is in. A project is a git
// checkout (each worktree is its own), or the plain folder outside one; `tops`
// says which, by "[machine, folder]". Unknown yet: `key` is null.
const TOPS = "gx7.terminals.tops";
export function project() {
  const space = spaces().find((s) => s.active);
  if (!space) return null;
  const tab = space.tabs.find((item) => item.active)?.id;
  const inTab = panes().filter((p) => p.tab === tab && p.terminal);
  // A shell's folder wanders; an agent's says which project this is.
  const others = panes().filter((p) => p.terminal && space.tabs.some((item) => item.id === p.tab));
  const lead = inTab.find((p) => p.focused && p.program?.agent) ?? inTab.find((p) => p.program?.agent)
    ?? inTab.find((p) => p.focused) ?? inTab[0];
  const anchor = lead?.program?.agent ? lead : others.find((p) => p.program?.agent) ?? others[0] ?? lead;
  const from = JSON.stringify([space.machine ?? null, anchor?.cwd || space.folder || "~"]);
  return {
    from,
    key: shared(TOPS)?.[from] ?? null,
    machine: space.machine ?? null,
    cwd: lead?.cwd || space.folder || (space.machine ? null : home()),
    pane: lead?.pane ?? null,
  };
}

const EMPTY = { open: false, groups: [], active: 0 };
const read = () => shared(KEY) ?? { sets: {} };
export const setOf = (key) => read().sets?.[key] ?? EMPTY;

function change(key, edit) {
  const all = JSON.parse(JSON.stringify(read()));
  all.sets ??= {};
  const set = all.sets[key] ?? { ...EMPTY, groups: [] };
  edit(set, all);
  if (set.groups.length) all.sets[key] = set; else delete all.sets[key];
  setShared(KEY, all);
}

const without = (set, address) => {
  if (set.runs) delete set.runs[address];
  const before = set.groups[set.active];
  set.groups = set.groups.map((group) => group.filter((a) => a !== address)).filter((group) => group.length);
  const at = set.groups.findIndex((group) => group.some((a) => before?.includes(a)));
  set.active = at >= 0 ? at : Math.max(0, Math.min(set.active, set.groups.length - 1));
  if (!set.groups.length) set.open = false;
};

// The scripts worth a button of their own, in this order; the rest are in the menu.
const FIRST = ["dev", "start", "test", "build", "lint"];
const SCRIPTS = "gx7.scripts"; // { key, tool, list: [{ name, text }], running: [name] }
const MOST_BUTTONS = 3;

const nodeId = (address) => `term-${address.replace(/[^\w-]/g, "_")}`;

export class Terminals {
  constructor() {
    this.born = new Map(); // address -> when, until the core lists it
    this.last = null;      // the panel's terminal last typed in
    this.busy = false;
  }

  // Finds the project of a folder seen for the first time.
  lookUp(cx, p) {
    if (!p || p.key || this.asking) return this.asking;
    const [machine, folder] = JSON.parse(p.from);
    this.asking = cx.spawn(async (cx) => {
      let top = folder;
      try {
        const r = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: folder === "~" ? undefined : folder, on: machine, timeout: 8000 });
        if (r.code === 0 && r.stdout.trim()) top = r.stdout.trim();
      } catch {}
      this.asking = null;
      setShared(TOPS, Object.fromEntries([...Object.entries(shared(TOPS) ?? {}), [p.from, JSON.stringify([machine, top])]].slice(-200)));
      cx.notify();
    });
    return this.asking;
  }

  here() {
    const p = project();
    return p && { ...p, set: setOf(p.key) };
  }

  // The panel's terminal holding the keyboard, if any.
  inside(set) {
    const f = focused();
    return f && f.pane === null && set.groups.flat().includes(f.terminal) ? f.terminal : null;
  }

  // The one a button acts on: the focused, the last used, or the group's last.
  current(set) {
    const group = set.groups[set.active] ?? [];
    return this.inside(set) ?? (group.includes(this.last) ? this.last : group.at(-1) ?? null);
  }

  async focus(cx, address) {
    if (!address) return;
    this.last = address;
    // The block takes a moment to be on screen.
    for (let i = 0; i < 20 && !find(layout(), nodeId(address)); i++) await cx.sleep(50);
    await cx.sleep(60);
    // Behind another window nothing is drawn, and there is no block to focus yet.
    if (find(layout(), nodeId(address)) && window()?.visible !== false) run("pane.focus", { terminal: address });
  }

  back(p) {
    if (p?.pane) run("pane.focus", { pane: p.pane });
  }

  async create(cx, p, beside) {
    if (this.busy) return;
    this.busy = true;
    try {
      const r = await hc(["run", "--bg", "--keep", "--rm", "--no-parent", "--no-notify", "--label", "gx7.terminal=1",
        ...(p.cwd ? ["--cwd", p.cwd] : []), ...(p.machine ? ["--on", p.machine] : []), "--json"]);
      if (r.code !== 0) throw new Error(r.stderr.trim() || "hc run failed");
      let address = JSON.parse(r.stdout).address;
      if (p.machine && !address.includes("/")) address = `${p.machine}/${address}`;
      this.born.set(address, Date.now());
      change(p.key, (set) => {
        const group = beside && set.groups.find((g) => g.includes(beside));
        if (group && group.length < MOST) {
          group.splice(group.indexOf(beside) + 1, 0, address);
          set.active = set.groups.indexOf(group);
        } else {
          set.groups.push([address]);
          set.active = set.groups.length - 1;
        }
        set.open = true;
      });
      await this.focus(cx, address);
      return address;
    } catch (e) {
      notify({ title: "Could not open a terminal", body: String(e?.message ?? e), level: "error" });
    } finally {
      this.busy = false;
    }
  }

  async open(cx, p) {
    if (find(layout(), "main-stack")?.active !== "work") run("layout.select", { stack: "main-stack", child: "work" });
    if (!p.set.groups.length) return this.create(cx, p);
    change(p.key, (set) => { set.open = true; });
    await this.focus(cx, this.current(p.set));
  }

  hide(p) {
    const typing = this.inside(p.set);
    change(p.key, (set, all) => { set.open = false; all.tall = false; });
    if (typing) this.back(p);
  }

  async kill(cx, p, address) {
    if (!address) return;
    const typing = this.inside(p.set) === address;
    run("terminal.kill", { terminal: address });
    change(p.key, (set, all) => { without(set, address); if (!set.open) all.tall = false; });
    const set = setOf(p.key);
    if (!set.open) this.back(p);
    else if (typing) await this.focus(cx, set.groups[set.active].at(-1));
  }

  // The project's package.json scripts, read again at most every 20 seconds.
  loadScripts(cx, p) {
    if (!p?.key || (this.scriptsOf === p.key && Date.now() - this.scriptsAt < 20000)) return;
    this.scriptsOf = p.key;
    this.scriptsAt = Date.now();
    const [on, top] = JSON.parse(p.key);
    cx.spawn(async () => {
      let next = { key: p.key, tool: "npm", list: [] };
      try {
        const file = JSON.parse(await readTextFile(`${top}/package.json`, { on }));
        const locks = await exec("ls", ["-a"], { cwd: top, on, timeout: 8000 });
        const has = (name) => locks.stdout.split("\n").includes(name);
        next.tool = file.packageManager?.split("@")[0] ?? (has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn"
          : has("bun.lock") || has("bun.lockb") ? "bun" : "npm");
        const at = (name) => FIRST.includes(name) ? FIRST.indexOf(name) : FIRST.length;
        next.list = Object.entries(file.scripts ?? {}).map(([name, text]) => ({ name, text: String(text) })).sort((a, b) => at(a.name) - at(b.name));
      } catch {}
      if (this.scriptsOf !== p.key) return;
      const now = shared(SCRIPTS) ?? {};
      if (JSON.stringify([now.key, now.tool, now.list]) !== JSON.stringify([next.key, next.tool, next.list])) setShared(SCRIPTS, { ...next, running: [] });
    });
  }

  // Which scripts still run: their terminal is busy with something other than the shell.
  running(set) {
    const busy = new Map(terminals().map((term) => [term.address, term.program && !term.program.shell]));
    return Object.entries(set.runs ?? {}).filter(([address]) => busy.get(address)).map(([, name]) => name);
  }

  // Runs a script in the panel: its own terminal again if it has one.
  async script(cx, p, name) {
    const { tool = "npm", list = [], key } = shared(SCRIPTS) ?? {};
    if (key !== p.key || !list.some((script) => script.name === name)) return;
    const mine = Object.entries(p.set.runs ?? {}).find(([address, ran]) => ran === name && p.set.groups.flat().includes(address))?.[0];
    if (mine) {
      change(p.key, (set) => { set.open = true; set.active = Math.max(0, set.groups.findIndex((g) => g.includes(mine))); });
      await this.focus(cx, mine);
      if (this.running(p.set).includes(name)) return;
      await hc(["send", mine, this.line(tool, name)]);
      return;
    }
    const address = await this.create(cx, { ...p, cwd: JSON.parse(p.key)[1] });
    if (!address) return;
    change(p.key, (set) => { set.runs = { ...(set.runs ?? {}), [address]: name }; });
    await cx.sleep(700); // the shell reads its startup files first
    await hc(["send", address, this.line(tool, name)]);
  }

  line(tool, name) {
    return `${tool} run ${/^[\w:.@/-]+$/.test(name) ? name : `'${name.replaceAll("'", "'\\''")}'`}`;
  }

  // Returns whether the command was one of the panel's.
  async command(cx, command) {
    let p = this.here();
    for (let i = 0; p && !p.key && i < 40; i++) { this.lookUp(cx, p); await cx.sleep(50); p = this.here(); }
    if (p && !p.key) p = null;
    if (!find(layout(), "term-panel")) {
      // A layout without the panel keeps Herdr's own meaning of these keys.
      if (command === "close-tab") run("tab.close");
      else if (command === "split-right") run("pane.split", { direction: "right" });
      else return command.startsWith("term-");
      return true;
    }
    const typing = p && this.inside(p.set);
    if (command === "close-tab") {
      if (typing) await this.kill(cx, p, typing); else run("tab.close");
      return true;
    }
    if (command === "split-right") {
      if (typing) await this.create(cx, p, typing); else run("pane.split", { direction: "right" });
      return true;
    }
    if (!command.startsWith("term-")) return false;
    if (!p) return true;
    const showing = p.set.open && p.set.groups.length > 0 && find(layout(), "main-stack")?.active === "work";
    if (command === "term-toggle") { // Ctrl+`: from the session, go to it first
      if (showing && typing) this.hide(p); else await this.open(cx, p);
    } else if (command === "term-panel") {
      if (showing) this.hide(p); else await this.open(cx, p);
    } else if (command === "term-new") {
      await this.create(cx, p);
    } else if (command === "term-split") {
      await this.create(cx, p, this.current(p.set));
    } else if (command === "term-kill") {
      await this.kill(cx, p, this.current(p.set));
    } else if (command === "term-tall") {
      change(p.key, (_set, all) => { all.tall = !all.tall; });
      await this.focus(cx, this.current(p.set));
    } else if (command.startsWith("term-run:")) {
      await this.script(cx, p, command.slice(9));
    } else if (command.startsWith("term-kill:")) {
      await this.kill(cx, p, command.slice(10));
    } else if (command.startsWith("term-go:")) {
      const address = command.slice(8);
      change(p.key, (set) => { set.active = Math.max(0, set.groups.findIndex((g) => g.includes(address))); });
      await this.focus(cx, address);
    }
    return true;
  }

  // Forgets terminals that ended by themselves (`exit`, Ctrl+D).
  prune() {
    const list = terminals();
    const machine = (address) => address.includes("/") ? address.split("/")[0] : "";
    const heard = new Set(list.map((term) => machine(term.address)));
    const live = new Set(list.filter((term) => !term.state || term.state === "live").map((term) => term.address));
    for (const [key, set] of Object.entries(read().sets ?? {})) {
      for (const address of set.groups.flat()) {
        if (live.has(address)) { this.born.delete(address); continue; }
        // An unread machine lists nothing yet, and a new terminal takes a moment.
        if (!heard.has(machine(address)) || Date.now() - (this.born.get(address) ?? 0) < 8000) continue;
        change(key, (s, all) => { without(s, address); if (!s.open) all.tall = false; });
      }
    }
  }

  // Writes the project's terminals into `draft()`, a copy of the layout, when
  // they differ from what `root` shows. The panel's height stays the person's.
  place(root, draft, atHome, cx) {
    const panel = find(root, "term-panel");
    if (!panel) return;
    const p = this.here();
    if (p && !p.key) { this.lookUp(cx, p); return; }
    this.loadScripts(cx, p);
    const running = p ? this.running(p.set) : [];
    const scripts = shared(SCRIPTS);
    if (scripts?.key === p?.key && scripts && JSON.stringify(scripts.running) !== JSON.stringify(running)) setShared(SCRIPTS, { ...scripts, running });
    const set = p?.set ?? EMPTY;
    const typing = this.inside(set);
    if (typing) this.last = typing;
    const group = set.groups[set.active] ?? [];
    const open = set.open && group.length > 0 && !atHome;
    const tall = open && Boolean(read().tall);
    const shown = (find(root, "term-body")?.children ?? []).map((node) => node.content?.terminal);
    const same = !open || (shown.length === group.length && group.every((a, i) => a === shown[i]));
    const stack = find(root, "main-stack");
    if (same && Boolean(panel.hidden) === !open && Boolean(stack.hidden) === tall) return;
    const next = draft();
    const to = find(next, "term-panel");
    to.hidden = !open;
    if (open) find(next, "term-body").children = group.map((address) => ({ id: nodeId(address), type: "block", min: 120, content: { terminal: address } }));
    if (tall && !stack.hidden) {
      this.px = panel.size?.px ?? HEIGHT;
      to.size = { weight: 1 };
    } else if (!tall && to.size?.px === undefined) {
      to.size = { px: this.px ?? HEIGHT };
    }
    find(next, "main-stack").hidden = tall;
  }
}

// Buttons for the usual scripts, and a menu with them all.
export function scriptButtons(t, most = MOST_BUTTONS) {
  const scripts = shared(SCRIPTS);
  if (!scripts?.list?.length || scripts.key !== project()?.key) return null;
  const usual = scripts.list.filter((script) => FIRST.includes(script.name)).slice(0, most);
  const chip = (id, tip) => h_flex().id(id).h(22).flex_none().px(8).gap(5).items_center().rounded(6).border_1().border_color(t.border)
    .text_size(11).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip);
  return h_flex().flex_none().gap(5).items_center()
    .children(usual.map(({ name, text }) => {
      const on = scripts.running.includes(name);
      return chip(`run-${name}`, on ? `${name} is running: click to see it` : text)
        .when(on, (el) => el.border_color(t.done).text_color(t.foreground))
        .on_click(() => run(`gx7-status.term-run:${name}`))
        .child(on ? div().size(6).rounded_full().bg(t.done).loop("opacity", { from: 0.35, to: 1, period: 1300 })
          : svg("mods/gx7-status/play.svg").size(9).text_color(t.accent))
        .child(div().child(name));
    }))
    .when(scripts.list.length > usual.length, (el) => el.child(chip("run-more", "Every script")
      .on_click(() => openOverlay({ mod: "gx7-scripts", kind: "popup", width: 260, height: Math.min(360, 40 + scripts.list.length * 38) }))
      .child(usual.length ? div().child("···") : h_flex().gap(5).items_center().child(svg("mods/gx7-status/play.svg").size(9).text_color(t.accent)).child(div().child("Scripts")))));
}

// The panel's header: one tab per group, one segment per terminal in it.
export function terminalBar() {
  const t = theme();
  const p = project();
  const set = p ? setOf(p.key) : EMPTY;
  const f = focused();
  const known = new Map(terminals().map((term) => [term.address, term]));
  const send = (command) => () => run(`gx7-status.${command}`);
  const button = (id, icon, label, command) => div()
    .id(id).size(24).flex_none().flex().items_center().justify_center().rounded(6)
    .text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
    .tooltip(label).on_click(send(command)).child(svg(icon).size(14));
  const segment = (address, active, split) => {
    const term = known.get(address);
    const name = term?.name || term?.program?.name || "shell";
    const program = term?.program;
    const here = f?.pane === null && f.terminal === address;
    return h_flex().id(`tt-${address}`).h_full().pl(9).pr(4).gap(6).items_center().cursor_pointer()
      .text_color(here || (active && !split) ? t.foreground : t.muted)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip((term?.cwd ?? "").replace(home(), "~") || name)
      .on_click(send(`term-go:${address}`))
      .child(program?.icon && !program.tint ? image(program.icon).w(13).h(13).flex_none() : svg(program?.icon ?? I("terminal")).size(13).flex_none())
      .child(div().max_w(140).truncate().child(name))
      .child(div().id(`tx-${address}`).size(16).flex_none().flex().items_center().justify_center().rounded(4)
        .text_color(t.dim).hover((s) => s.bg(t.raised).text_color(t.foreground)).tooltip("Kill terminal")
        .on_click((_e, cx) => { cx.stop_propagation(); run(`gx7-status.term-kill:${address}`); })
        .child(svg(I("x")).size(10)));
  };
  const scripts = scriptButtons(t);
  return h_flex().size_full().pl(8).pr(6).gap(6).items_center().border_b(1).border_color(t.border).text_size(12)
    .child(h_flex().id("tt-list").flex_1().min_w(0).gap(5).items_center().overflow_x_scrollbar()
      .children(set.groups.map((group, i) => h_flex().h(24).flex_none().rounded(6).overflow_hidden().border_1()
        .border_color(i === set.active ? t.input : t.border)
        .when(i === set.active, (el) => el.bg(t.selected))
        .children(group.map((address) => segment(address, i === set.active, group.length > 1))))))
    .when(Boolean(scripts), (el) => el.child(scripts))
    .child(button("tb-new", I("plus"), "New terminal (⌃⇧`)", "term-new"))
    .child(button("tb-split", "mods/pane/split-right.svg", "Split terminal (⌘D)", "term-split"))
    .child(button("tb-kill", "mods/gx7-status/trash.svg", "Kill terminal (⌘W)", "term-kill"))
    .child(button("tb-tall", read().tall ? "mods/pane/unzoom.svg" : "mods/pane/zoom.svg", read().tall ? "Restore size" : "Maximize", "term-tall"))
    .child(button("tb-hide", I("x"), "Hide the panel (⌘J)", "term-panel"));
}
