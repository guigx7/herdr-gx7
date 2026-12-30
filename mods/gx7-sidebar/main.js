// The gx7 sidebar: the window's top row, its fixed actions, workstreams
// (spaces) and sessions (tabs) grouped by recency, and the person's footer.
// The layout places three copies of this mod: part "head", "nav" and "foot";
// a fourth part, "list", holds workstreams and sessions.
//
// Clicks: a workstream selects its space, a session selects its tab and shows
// the work area. The flower goes back to the home screen.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { spaces, agents, panes, machines, run, openOverlay, theme, layout, window, home, props, shared, setShared, nextCommand, updates, settings, exec, checking, setAgentOrder, appHome, terminals } from "herdr";
import { Pulls } from "./pulls.js";
import { Reviews } from "./reviews.js";
import { SessionPrs, ORDER } from "./session-prs.js";
import { GAP, SLOT, tops, slotAt, moves } from "./drag.js";
import { crab, BEATS } from "./crab.js";
import { Doing, scene } from "./doing.js";
import { ClaudeSync, CLAUDE_COLORS, claudeColor, isClaude } from "./claude.js";

// Where a session's pull request stands: its words and colour.
const REVIEW = {
  changes: ["Changes requested", (t) => t.blocked],
  waiting: ["Awaiting review", () => "#ff9f43"],
  approved: ["Approved", (t) => t.done],
  merged: ["Merged", () => "#a371f7"],
  draft: ["Draft", (t) => t.dim],
  closed: ["Closed", (t) => t.dim],
};

const I = (name) => `mods/workspace-chrome/${name}.svg`;
const RAIL_ICON_SIZE = 18;

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The rail goes by the sidebar's width, so dragging its edge narrows it too.
const rail = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 208;
const stack = () => find(layout(), "main-stack");
const startSession = () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 });

function showWork() {
  if (stack()?.active !== "work") run("layout.select", { stack: "main-stack", child: "work" });
}
// Return to the last expanded width after the icon rail.
function toggleRail() {
  if (rail()) {
    const width = shared("gx7.rail.width");
    run("layout.resize", { id: "sidebar", px: typeof width === "number" && width >= 208 ? width : 288 });
  } else {
    setShared("gx7.rail.width", find(layout(), "sidebar")?.size?.px ?? 288);
    run("layout.resize", { id: "sidebar", px: 44 });
  }
}

function showHome() {
  if (stack()?.active !== "home") run("layout.select", { stack: "main-stack", child: "home" });
}

// Every agent at a glance; a layout without that page has the list instead.
function showAgents() {
  if (!stack()?.children?.some((child) => child.id === "overview")) openOverlay({ mod: "agents", kind: "dialog", width: 420, height: 560 });
  else run("layout.select", { stack: "main-stack", child: stack().active === "overview" ? "work" : "overview" });
}

// The pull requests waiting for the person's review.
function showReviews() {
  if (!stack()?.children?.some((child) => child.id === "reviews")) openOverlay({ mod: "gx7-reviews", kind: "dialog", width: 900, height: 640 });
  else run("layout.select", { stack: "main-stack", child: stack().active === "reviews" ? "work" : "reviews" });
}
const showMore = () => run("mod.open", { name: "gx7-more" });

function ago(ms) {
  if (!ms) return "";
  const minutes = Math.floor((Date.now() - ms) / 60000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return days < 7 ? `${days}d` : `${Math.floor(days / 7)}w`;
}

// Agents waiting for the person: questions first, then the longest wait.
function waitingAgents() {
  return agents().filter((a) => a.status === "blocked" || a.status === "done")
    .sort((a, b) => (a.status === "blocked" ? 0 : 1) - (b.status === "blocked" ? 0 : 1) || (a.since ?? Infinity) - (b.since ?? Infinity));
}

// A repo's name from its git folder: the folder holding .git or .bare.
function repoName(common) {
  const parts = common.split(/[\\/]/).filter(Boolean);
  const own = parts.pop() ?? common;
  return own === ".git" || own === ".bare" ? parts.pop() ?? own : own.replace(/\.git$/, "");
}

// A session's name: what someone called it, else what runs in it ("OpenCode"),
// else its number.
const strip = (text) => (text ?? "").replace(/^[^\p{L}\p{N}~/]+/u, "").trim();

function sessionName(tab, pane, space) {
  if (tab.named) return tab.name;
  const program = pane?.program;
  if (program?.shell) {
    // A plain terminal: the folder it is in, unless that's the project's own.
    const cwd = pane.cwd?.replace(/\/+$/, "");
    if (!cwd || !space || cwd === space.folder?.replace(/\/+$/, "")) return `Terminal ${tab.index ?? ""}`.trim();
    return cwd === home() ? "~" : cwd.split("/").pop() || cwd;
  }
  const title = strip(pane?.title);
  if (title && title !== program?.name && !/^[~/]|^[A-Za-z]:\\/.test(title)) return title;
  return program?.name ?? tab.name;
}

// What an agent is up to, in its own words when it reports them.
function activity(pane, report, name) {
  const said = strip(report?.msg);
  if (pane.status === "working") return said || "Working…";
  if (pane.status === "blocked") return said || "Waiting for your answer";
  if (pane.status === "done") return "Finished";
  const program = pane.program?.name;
  return program && program !== name ? `${program} · ready` : "Ready";
}

// The likeliest square logo among a repo's files, or null.
function bestLogo(files) {
  const rank = (path) => {
    const name = path.split("/").pop().toLowerCase();
    if (!/^(favicon|apple-(touch-)?icon|icon|logo)[^/]*\.(png|svg)$/.test(name)) return null;
    if (/(^|\/)(\.|docs?\/|dist\/|node_modules\/|e-?mail)/i.test(path)) return null;
    if (/horizontal|longa?|large|wide|branc|white|16x16/.test(name)) return null;
    return (name.startsWith("favicon") ? 0 : name.startsWith("logo") ? 20 : 10) + path.split("/").length;
  };
  return files.map((path) => [rank(path), path]).filter(([n]) => n !== null).sort((a, b) => a[0] - b[0])[0]?.[1] ?? null;
}

function hash(text) {
  let n = 5381;
  for (const c of text) n = ((n * 33) ^ c.codePointAt(0)) >>> 0;
  return n.toString(36);
}

// Projects, terminals and agents without a /color: apart from Claude's eight.
const COLORS = ["#2dd4bf", "#a3e635", "#818cf8", "#e879f9", "#fda4af", "#fde047", "#7dd3fc", "#6ee7b7",
  "#c4b5fd", "#fdba74", "#94a3b8", "#a8794f"];
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (parts) => `#${parts.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;

// A colour at some strength over the sidebar's near-black, then lightened.
function blend(color, strength, light = 0) {
  return hex(rgb(color).map((v, i) => { const under = rgb(theme().chrome)[i], base = under + (v - under) * strength; return base + (255 - base) * light; }));
}

// What reads on a solid colour: white, or near-black on the pale ones.
function ink(color) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 > 165 ? "#14110f" : "#ffffff";
}

// A program's glyph on its session's colour. Claude's is one shape, so it can
// be drawn in the ink; the other pictures keep their own colours.
function glyphOn(program, color, size) {
  const icon = program?.icon ?? "mods/workspace-chrome/terminal.svg";
  const own = program?.icon && !program.tint && program.key !== "claude";
  return own ? image(icon).w(size).h(size).flex_none() : svg(icon).size(size).flex_none().text_color(ink(color));
}

// A random colour not in use, from the few that stand furthest from the rest.
function freshColor(used) {
  const far = (color) => Math.min(Infinity, ...used.map((u) => Math.hypot(...rgb(u).map((v, i) => v - rgb(color)[i]))));
  let free = COLORS.filter((c) => !used.includes(c));
  if (!free.length) {
    free = Array.from({ length: 60 }, () => hex([0, 0, 0].map(() => 50 + Math.random() * 190))).filter((c) => !used.includes(c));
  }
  const best = free.map((c) => [far(c), c]).sort((a, b) => b[0] - a[0]).slice(0, used.length ? 3 : free.length);
  return best[Math.floor(Math.random() * best.length)][1];
}

// A space's branch. Herdr names the focused pane's, which a mod pane (a file
// beside the session) hasn't: then it is the branch of a terminal there.
const branchOf = (space) => space?.branch ?? panes().find((p) => p.branch && space?.tabs.some((tab) => tab.id === p.tab))?.branch ?? null;

export default class GX7Sidebar extends View {
  init(_props, cx) {
    const part = props()?.part ?? "list";
    if (part === "list") {
      let folded;
      try { folded = JSON.parse(localStorage.getItem("gx7.folded")); } catch {}
      this.folded = new Set(Array.isArray(folded) ? folded : ["settled"]);
      this.mine = localStorage.getItem("gx7.mine") === "1";
      this.drag = null; // the project being pressed or dragged
      this.landed = null; // the order just dropped, until Herdr has it too
      this.heights = {}; // project -> its card's height
      this.scroll = ScrollHandle.new();
      this.hovered = null;
      this.git = new Map(); // place -> { repo, name, linked }
      this.asked = new Map();
      this.asking = new Set();
      this.logos = new Map(); // repo -> image path, null: none (yet)
      if (!checking()) this.followClaude(cx);
      cx.timer.every(60000, (cx) => { if (!rail()) cx.notify(); });
    }
    if (part === "nav" && !checking()) {
      const reviews = new Reviews();
      reviews.look(cx);
      cx.timer.every(2000, (cx) => reviews.look(cx));
    }
    // The status bar forwards toggle requests to the head while it is visible.
    if (part === "head") {
      cx.spawn(async (cx) => {
        for (;;) {
          try {
            const command = await nextCommand();
            if (command === "toggle") toggleRail();
          } catch {
            return;
          }
          cx.notify();
        }
      });
    }
  }

  // This mod's own icons.
  m(name) {
    return `mods/gx7-sidebar/${name}.svg`;
  }
  fold(id, cx) {
    if (this.folded.has(id)) this.folded.delete(id);
    else this.folded.add(id);
    localStorage.setItem("gx7.folded", JSON.stringify([...this.folded]));
    if (cx) cx.notify();
  }

  section(t, label, id, action, right) {
    const open = !this.folded.has(id);
    return h_flex()
      .id(`sec-${id}`)
      .h(30)
      .flex_none()
      .px(8)
      .pt(8)
      .gap(6)
      .items_center()
      .text_size(10.5)
      .font_medium()
      .text_color(t.dim)
      .when(Boolean(action), (el) => el.cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); action(cx); }))
      .child(div().flex_1().truncate().child(label.toUpperCase()))
      .when(Boolean(right), (el) => el.child(right))
      .when(Boolean(action), (el) => el.child(svg(I(open ? "chevron-down" : "chevron-right")).size(11).flex_none()));
  }

  // Without a footer in the layout, its buttons live up here.
  head(t, compact) {
    const w = window();
    const alone = !find(layout(), "sidebar-footer");
    if (compact) return v_flex().size_full().bg(t.chrome).items_center().justify_center()
      .when(alone, (el) => el.child(div().id("gx7-unfold").size(26).flex().items_center().justify_center().rounded(7)
        .text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Show the sidebar")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(toggleRail).child(svg(I("panel-right")).size(16))));
    const icon = (id, name, action, tip) => div()
      .id(id)
      .size(26)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(6)
      .text_color(t.dim)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(action)
      .child(svg(name).size(15));
    return h_flex()
      .size_full()
      .items_center()
      .gap(4)
      .pl(10)
      .pr(10)
      .child(div()
        .id("gx7-sidebar-toggle")
        .size(26)
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(7)
        .cursor_pointer()
        .text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Collapse the sidebar")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(toggleRail)
        .child(svg(I("panel-right")).size(16)))
      .child(div().flex_1())
      .child(icon("gx7-more", I("layers"), showMore, "More"))
      .child(icon("gx7-prev", I("chevron-left"), () => run("space.prev"), "Previous project"))
      .child(icon("gx7-next", I("chevron-right"), () => run("space.next"), "Next project"))
      .when(alone, (el) => el.child(icon("gx7-settings", I("settings"), () => run("app.settings"), updates()?.app?.ready ? "Settings: an update is ready" : "Settings")
        .relative().when(Boolean(updates()?.app?.ready), (gear) => gear.child(div().absolute().top(3).right(3).size(5).rounded_full().bg(t.accent)))))
      .when(Boolean(w?.buttons), (el) => el
        .child(icon("gx7-minimize", "mods/tabs/win-min.svg", () => run("window.minimize"), "Minimize"))
        .child(icon("gx7-maximize", w.maximized ? "mods/tabs/win-restore.svg" : "mods/tabs/win-max.svg",
          () => run("window.maximize"), w.maximized ? "Restore" : "Maximize"))
        .child(icon("gx7-close-window", "mods/tabs/win-close.svg", () => run("window.close"), "Close window")));
  }

  // The strip over the work area: room for the window buttons, then the
  // toggle of the Files panel, which sits on the left.
  top(t) {
    const w = window();
    const lights = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen;
    // Native window buttons stay the same size when Herdr zoom changes.
    const left = lights ? ((layout()?.traffic_lights?.[0] ?? 12) + 64) / settings().zoom : 12;
    const open = !find(layout(), "panel")?.hidden;
    return h_flex().size_full().items_center().pl(left)
      .child(div()
        .id("gx7-panel-toggle")
        .size(26)
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(7)
        .cursor_pointer()
        .text_color(open ? t.muted : t.dim)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(open ? "Hide the left panel" : "Show the left panel")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => run(open ? "layout.hide" : "layout.show", { id: "panel" }))
        .child(svg(I("panel-left")).size(16)))
      .when(Boolean(find(layout(), "term-panel")), (el) => {
        const shown = !find(layout(), "term-panel").hidden;
        return el.child(div().id("gx7-terminal-toggle").size(26).flex_none().flex().items_center().justify_center().rounded(7)
          .cursor_pointer().text_color(shown ? t.muted : t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip(shown ? "Hide the terminal" : "Show the terminal")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click(() => run("gx7-status.term-panel"))
          .child(svg(I("panel-bottom")).size(16)));
      })
      .when(Boolean(this.where()), (el) => el.child(this.title(t, left + 26 + (find(layout(), "term-panel") ? 26 : 0))));
  }

  // The project and session on screen, or null on the home and agents pages.
  where() {
    const space = spaces().find((s) => s.active);
    const tab = space?.tabs.find((item) => item.active);
    if (!tab || (stack() && stack().active !== "work")) return null;
    const own = panes().filter((pane) => pane.tab === tab.id && pane.terminal);
    const pane = own.find((p) => p.program?.agent) ?? own[0];
    const project = (shared("gx7.projects") ?? []).find((p) => p.spaces.includes(space.id));
    return { tab, project: project ?? { name: space.name, color: COLORS[0] }, name: sessionName(tab, pane, space),
      color: shared("gx7.palette")?.[tab.id] ?? COLORS[0] };
  }

  // Above the session, in line with its pane: the repo, then the session's name.
  title(t, used) {
    const { tab, project, name, color } = this.where();
    const panel = find(layout(), "panel");
    const start = panel && !panel.hidden ? (panel.size?.px ?? 300) + 10 : 0;
    return h_flex().flex_1().min_w(0).h_full().pl(Math.max(14, start - used)).pr(16).gap(9).items_center()
      .child(this.mark(project.name, project.color, project.logo, 20, project.emoji ? { emoji: project.emoji } : null))
      .child(div().flex_none().max_w(260).truncate().text_size(13).font_medium().text_color(t.foreground).child(project.name))
      .child(svg(I("chevron-right")).size(12).flex_none().text_color(t.dim))
      .child(div().size(7).flex_none().rounded_full().bg(color))
      .child(div().id("gx7-title-session").min_w(0).truncate().text_size(13).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
        .tooltip(`${name} (click to rename)`)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => run("tab.rename", { id: tab.id })).child(name));
  }

  // One row of icons, or a column of them on the rail.
  fitNav(compact) {
    const px = compact ? (find(layout(), "sidebar-footer") ? 186 : 216) : 46;
    const now = find(layout(), "sidebar-nav")?.size?.px;
    if (checking() || now === undefined || now === px || this.navPx === px) return;
    this.navPx = px;
    run("layout.resize", { id: "sidebar-nav", px });
  }

  navPart(t, compact) {
    this.fitNav(compact);
    const atHome = stack()?.active === "home";
    const list = agents();
    const needing = list.filter((a) => a.status === "blocked" || a.status === "done").length;
    const working = list.filter((a) => a.status === "working").length;
    const search = () => run("mod.open", { name: "picker" });
    const reviews = shared("gx7.reviews")?.total ?? 0;
    const waiting = reviews ? `${reviews} pull request${reviews === 1 ? "" : "s"} to review` : "Pull requests to review";
    if (compact) {
      const cell = (id, name, action, tip, tone) => div()
        .id(id)
        .w(32)
        .h(28)
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(7)
        .text_color(tone ?? t.muted)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(tip)
        .on_click(action)
        .child(svg(name).size(RAIL_ICON_SIZE));
      return v_flex().size_full().items_center().pt(2).gap(2)
        .child(cell("gx7-home", this.m("house"), showHome, "Home", atHome ? t.foreground : undefined))
        .child(cell("gx7-new", I("plus"), startSession, "New session"))
        .child(cell("gx7-search", I("search"), search, "Search"))
        .child(cell("gx7-reviews", this.m("pull"), showReviews, waiting, stack()?.active === "reviews" ? t.foreground : reviews ? "#ff9f43" : undefined))
        .child(cell("gx7-agents", this.m("robot"), showAgents, needing ? `${needing} need attention` : "Agents", needing ? t.accent : working ? t.working : undefined))
        .child(cell("gx7-more", I("layers"), showMore, "More"))
        .when(!find(layout(), "sidebar-footer"), (el) => el.child(cell("gx7-settings", I("settings"), () => run("app.settings"), "Settings")));
    }
    const cell = (id, icon, label, action, { on = false, count = 0, busy = false } = {}) => div()
      .id(id)
      .relative()
      .flex_1()
      .h(34)
      .flex()
      .items_center()
      .justify_center()
      .rounded(8)
      .bg(on ? blend(t.accent, 0.24) : t.surface)
      .border_1()
      .border_color(on ? blend(t.accent, 0.6) : t.border)
      .text_color(on ? t.foreground : t.muted)
      .cursor_pointer()
      .hover((s) => s.bg(on ? blend(t.accent, 0.32) : t.raised).text_color(t.foreground))
      .tooltip(label)
      .on_click(action)
      .child(svg(icon).size(16))
      .when(count > 0, (el) => el.child(div().absolute().top(-4).right(-3).min_w(15).h(15).px(4).rounded_full()
        .bg(t.accent).flex().items_center().justify_center()
        .text_size(9.5).line_height("15px").font_bold().text_color("#ffffff").child(String(count))))
      .when(!count && busy, (el) => el.child(div().absolute().top(5).right(5).size(6).rounded_full().bg(t.working)
        .loop("opacity", { from: 0.35, to: 1, period: 1300 })));
    return h_flex().size_full().gap(6).px(4).items_center()
      .child(cell("gx7-home", this.m("house"), "Home", showHome, { on: atHome }))
      .child(cell("gx7-new", I("plus"), "New session", startSession))
      .child(cell("gx7-search", I("search"), "Search tabs, projects and agents", search))
      .child(cell("gx7-reviews", this.m("pull"), waiting, showReviews, { on: stack()?.active === "reviews", count: reviews }))
      .child(cell("gx7-agents", this.m("robot"),
        needing ? `Agents: ${needing} need you` : working ? `Agents: ${working} working` : "Agents",
        showAgents, { on: stack()?.active === "overview", count: needing, busy: working > 0 }));
  }


  // Every project and session gets a colour nobody else is using, picked at
  // random when it first shows and kept until it closes. Claude sessions take
  // one of the eight its /color knows, so those can repeat past eight.
  colors(ids, claude) {
    const kept = shared("gx7.palette") ?? {};
    const theirs = new Set(Object.values(CLAUDE_COLORS));
    const missing = ids.filter((id) => !kept[id] || claude.has(id) !== theirs.has(kept[id]));
    if (!missing.length || checking()) return kept;
    // A machine still loading hides its sessions: only forget when all answer.
    const all = machines().every((machine) => machine.layout === "ready");
    const live = new Set(ids);
    const next = Object.fromEntries(Object.entries(kept).filter(([id]) => (!all || live.has(id)) && !missing.includes(id)));
    for (const id of missing) next[id] = (claude.has(id) ? claudeColor : freshColor)(Object.values(next));
    setShared("gx7.palette", next);
    return next;
  }

  // Follows Claude's /color both ways, every few
  // seconds, or three times a minute while the window is out of sight.
  followClaude(cx) {
    const sync = this.claude = new ClaudeSync();
    this.sessionPrs = new SessionPrs();
    // The figure follows the tools closely: a light look, only at those working.
    const doing = this.doing = new Doing();
    let looking = false;
    cx.timer.every(1000, (cx) => {
      if (!this.resting || rail() || window()?.visible === false) return;
      this.beat = ((this.beat ?? 0) + 1) % BEATS;
      cx.notify();
    });
    cx.timer.every(1500, (cx) => {
      if (looking || rail() || window()?.visible === false) return;
      looking = true;
      cx.spawn(async (cx) => {
        try {
          const files = shared("gx7.transcripts") ?? {};
          if (await doing.look(Object.fromEntries(agents().filter((agent) => agent.status === "working" && files[agent.address]).map((agent) => [agent.address, files[agent.address]])))) cx.notify();
        } catch {} finally {
          looking = false;
        }
      });
    });
    let busy = false;
    let skipped = 0;
    cx.timer.every(4000, (cx) => {
      if (busy) return;
      if (window()?.visible === false && ++skipped < 5) return;
      skipped = 0;
      busy = true;
      cx.spawn(async (cx) => {
        try {
          const changed = await sync.look(shared("gx7.palette") ?? {});
          if (Object.keys(changed).length) setShared("gx7.palette", { ...(shared("gx7.palette") ?? {}), ...changed });
        } catch {}
        this.sessionPrs.look(agents().flatMap((agent) => this.prUrls(agent.address)), cx);
        busy = false;
      });
    });
  }

  // A project's logo, found among its repo's tracked files and shrunk into
  // Herdr's data folder. Local repos only; others keep their initials.
  findLogo(git, cx) {
    if (!git || checking() || this.logos.has(git.repo)) return;
    this.logos.set(git.repo, null);
    const [on] = JSON.parse(git.repo);
    if (on || window()?.platform !== "macos") return;
    cx.spawn(async (cx) => {
      try {
        const files = await exec("git", ["ls-files", "-z"], { cwd: git.top });
        if (files.code !== 0) return;
        const pick = shared("gx7.logos.picked")?.[git.name] ?? bestLogo(files.stdout.split("\0"));
        if (!pick) return;
        const name = `${git.name.replace(/[^\w.-]/g, "_")}-${hash(git.repo + pick)}.png`;
        const folder = `${appHome()}/data/gx7-logos`;
        await exec("mkdir", ["-p", folder]);
        const made = await exec("sips", ["-s", "format", "png", "-Z", "96", `${git.top}/${pick}`, "--out", `${folder}/${name}`]);
        if (made.code !== 0) return;
        this.logos.set(git.repo, `data/gx7-logos/${name}`);
        cx.notify();
      } catch {}
    });
  }

  // A project's mark: its logo on a light tile, a house for home, else initials.
  mark(name, color, logo, size = 20, icon = null) {
    if (icon?.emoji) return div().size(size).flex_none().flex().items_center().justify_center().rounded(6)
      .bg(blend(color, 0.32)).text_size(Math.round(size * 0.58)).child(icon.emoji);
    logo = icon?.image ?? logo;
    const tile = div().size(size).flex_none().flex().items_center().justify_center().rounded(6).overflow_hidden();
    if (logo) return tile.bg("#f4f4f5").child(image(logo).w(size - 4).h(size - 4));
    tile.bg(color).text_color(ink(color));
    if (name === "~") return tile.child(svg(this.m("house")).size(size - 8));
    const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const initials = words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2);
    return tile.text_size(10.5).font_bold().child(initials.toUpperCase());
  }

  // A session's mark: what runs in it, on the session's own colour, with its
  // status on the corner.
  // Claude's figure acts out what the session is doing, given its `act`.
  badgeOf(t, program, color, status, size = 26, act = null, turn = 0, key = "") {
    // Claude's glyph is wide and short: it takes nearly the whole tile.
    const glyph = Math.round(size * (program?.key === "claude" ? 0.76 : 0.62));
    return div().relative().size(size + 2).flex_none().flex().items_center().justify_center()
      .child(act ? crab(act, size, color, blend(color, 0.45), (this.beat ?? 0) + turn, key) : div().size(size).flex().items_center().justify_center().rounded(size > 28 ? 9 : 7)
        .bg(color).child(glyphOn(program, color, glyph)))
      .when(Boolean(status) && status !== "idle", (el) => el.child(div().absolute().right(-2).bottom(-2).size(11).rounded_full()
        .bg(t.chrome).flex().items_center().justify_center()
        .child(div().size(7).rounded_full().bg(t[status] ?? t.dim)
          .when(status === "working", (dot) => dot.loop("opacity", { from: 0.35, to: 1, period: 1300 })))));
  }

  workstreams(t, compact) {
    const list = spaces();
    if (compact) {
      return v_flex().w_full().items_center().gap(3).pt(6)
        .children(list.map((s) => div()
          .id(`ws-${s.id}`)
          .relative()
          .size(26)
          .flex_none()
          .flex()
          .items_center()
          .justify_center()
          .rounded(7)
          .text_size(11.5)
          .font_semibold()
          .text_color(s.active ? t.foreground : t.muted)
          .when(s.active, (el) => el.bg(t.selected))
          .hover((s2) => s2.bg(t.hover))
          .tooltip(s.name)
          .on_click(() => { run("space.select", { id: s.id }); showWork(); })
          .child([...s.name][0]?.toUpperCase() ?? "?")
          .when(Boolean(s.status), (s2) => s2.child(div().absolute().right(4).bottom(4).size(5).rounded_full().bg(t[s.status] ?? t.dim)))));
    }
    return this.projects(t, list);
  }

  // Which repo each place belongs to, asked of git once per folder. A folder
  // outside any repo, or one git couldn't answer for, is asked again later.
  lookUp(keys, cx) {
    if (checking()) return;
    const now = Date.now();
    const due = keys.filter((key) => key && !this.asking.has(key) && !this.git.get(key)
      && now - (this.asked.get(key) ?? 0) > 55000);
    if (!due.length) return;
    for (const key of due) { this.asking.add(key); this.asked.set(key, now); }
    cx.spawn(async (cx) => {
      for (const key of due) {
        const [on, cwd] = JSON.parse(key);
        try {
          const read = async (what) => {
            const r = await exec("git", ["rev-parse", "--path-format=absolute", what], { cwd, on, timeout: 8000 });
            return r.code === 0 ? r.stdout.replace(/\r?\n$/, "") : null;
          };
          const top = await read("--show-toplevel");
          const common = top && await read("--git-common-dir");
          if (common) {
            this.git.set(key, { repo: JSON.stringify([on, common]), name: repoName(common), top, linked: common !== `${top}/.git` });
          }
        } catch {}
        this.asking.delete(key);
        cx.notify();
      }
    });
  }

  // Projects in order: a space with its repo's worktree spaces under it.
  // Worktrees whose main checkout isn't open share a header of their own.
  groups(list, lead, cx) {
    const places = list.map((space) => {
      const cwd = space.tabs.map((tab) => lead.get(tab.id)?.cwd).find(Boolean) ?? space.folder;
      return { space, key: cwd ? JSON.stringify([space.machine, cwd]) : null };
    });
    this.lookUp([...new Set(places.map((p) => p.key))], cx);
    this.known = places.every(({ key }) => !key || (this.asked.has(key) && !this.asking.has(key)) || this.git.has(key)); // git has answered for every folder
    const rows = places.map(({ space, key }) => ({ space, git: this.git.get(key) ?? null }));
    const mains = new Map();
    const groups = [];
    for (const { space, git } of rows) {
      if (git?.linked) continue;
      const group = { id: `p:${space.id}`, name: space.name, main: space, git, trees: [] };
      groups.push(group);
      if (git && !mains.has(git.repo)) mains.set(git.repo, group);
    }
    for (const { space, git } of rows) {
      if (!git?.linked) continue;
      let group = mains.get(git.repo);
      if (!group) {
        group = { id: `p:${git.repo}`, name: git.name, main: null, git, trees: [] };
        mains.set(git.repo, group);
        groups.push(group);
      }
      group.trees.push(space);
    }
    const first = (group) => (group.main ?? group.trees[0]).index;
    const machine = (group) => (group.main ?? group.trees[0]).machine ?? "";
    // Herdr keeps each machine's spaces together, so only sort within a machine.
    const order = [...new Set(list.map((space) => space.machine ?? ""))];
    return groups.sort((a, b) => order.indexOf(machine(a)) - order.indexOf(machine(b)) || first(a) - first(b));
  }

  // How many sessions work and how many wait, as small dots with numbers.
  counts(t, tabs, folded) {
    const working = tabs.filter((tab) => tab.status === "working").length;
    const waiting = tabs.filter((tab) => tab.status === "blocked" || tab.status === "done").length;
    const pair = (color, count, pulse) => h_flex().flex_none().gap(3).items_center()
      .child(div().size(5).rounded_full().bg(color)
        .when(pulse, (el) => el.loop("opacity", { from: 0.35, to: 1, period: 1300 })))
      .child(div().text_color(color).child(String(count)));
    return h_flex().flex_none().gap(7).items_center().font_family("Geist Mono").text_size(10.5)
      .when(waiting > 0, (el) => el.child(pair(t.accent, waiting, false)))
      .when(working > 0, (el) => el.child(pair(t.working, working, true)))
      .when(folded, (el) => el.child(div().text_color(t.dim).child(`${tabs.length}`)));
  }

  small(t, id, icon, label, action) {
    return div()
      .id(id)
      .size(18)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(4)
      .text_color(t.dim)
      .cursor_pointer()
      .hover((s) => s.bg(t.raised).text_color(t.foreground))
      .tooltip(label)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); action(cx); })
      .child(svg(icon).size(11));
  }

  hover(id) {
    return (over, cx) => {
      if (over ? this.hovered === id : this.hovered !== id) return;
      this.hovered = over ? id : null;
      cx.notify();
    };
  }

  // Agents waiting for the person, in every project.
  needs(t, lead, colors) {
    const queue = waitingAgents();
    if (!queue.length) return div();
    const tabs = new Map(spaces().flatMap((space) => space.tabs.map((tab) => [tab.id, tab])));
    return v_flex()
      .child(h_flex().h(30).flex_none().px(8).pt(8).gap(6).items_center().text_size(10.5).font_medium().text_color(t.accent)
        .child(div().flex_1().child(`NEEDS YOU · ${queue.length}`)))
      .children(queue.map((agent) => {
        const tab = tabs.get(agent.tab);
        const name = agent.pane_name ?? (tab ? sessionName(tab, lead.get(tab.id), spaces().find((s) => s.id === agent.space)) : agent.title);
        return h_flex()
          .id(`needs-${agent.address}`)
          .h(38)
          .flex_none()
          .px(8)
          .gap(8)
          .rounded(6)
          .items_center()
          .text_size(13)
          .text_color(t.foreground)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .tooltip(`${agent.space_name}: ${agent.status === "blocked" ? "waiting for your answer" : "finished"}`)
          .on_click(() => { run("agent.focus", { terminal: agent.address }); showWork(); })
          .child(this.badgeOf(t, agent.program, colors[agent.tab] ?? COLORS[0], agent.status, ...(isClaude(agent) ? [32, scene(agent.status)] : [])))
          .child(div().flex_1().min_w(0).truncate().child(name))
          .child(div().flex_none().max_w(96).truncate().text_size(11).text_color(t.muted).child(agent.space_name))
          .child(div().flex_none().font_family("Geist Mono").text_size(10.5).text_color(t.dim).child(ago(agent.since)));
      }));
  }

  // A session: one tab. `indent` puts it under its project or worktree.
  session(t, space, tab, lead, indent, settled, colors) {
    const color = colors[tab.id] ?? COLORS[0];
    const on = tab.active && space.active;
    const id = `session-${tab.id}`;
    const hovered = this.hovered === id;
    const working = tab.status === "working";
    const time = ago(working ? tab.working_since ?? tab.changed_at : tab.changed_at);
    const pane = lead.get(tab.id);
    const name = sessionName(tab, pane, space);
    const doing = pane?.program?.agent && !settled ? activity(pane, this.reports.get(pane.terminal), name) : null;
    const tone = { working: t.working, blocked: t.blocked, done: t.done }[pane?.status] ?? t.dim;
    const review = doing ? this.review(t, tab, pane) : null;
    const act = doing && pane.program.key === "claude" ? scene(tab.status || pane.status, tab.changed_at, Date.now(), this.doing?.of(pane.terminal)) : null;
    return h_flex()
      .id(id)
      .h(review ? 68 : doing ? 50 : 36)
      .mx(3)
      .flex_none()
      .pl(indent)
      .pr(8)
      .gap(8)
      .rounded(7)
      .items_center()
      .text_size(13)
      .text_color(on ? t.foreground : settled ? t.dim : t.muted)
      .when(on, (el) => el.bg(blend(color, 0.2)))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .cursor_pointer()
      .on_hover(this.hover(id))
      .on_click(() => { run("space.select", { id: space.id }); run("tab.select", { id: tab.id }); showWork(); })
      .on_mouse_down("left", (e) => { if (e.click_count === 2) run("tab.rename", { id: tab.id }); })
      .on_mouse_down("right", () => openOverlay({ mod: "menu", kind: "popup", width: 220, height: 320, props: { tab: "tab", target: { id: tab.id, space: space.id } } }))
      .child(this.badgeOf(t, pane?.program, color, tab.status, act ? 40 : doing ? 34 : 26, act, act === "idle" ? this.resting++ * 3 : 0, tab.id))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().w_full().truncate().child(name))
        .when(Boolean(doing), (el) => el.child(div().w_full().truncate().text_size(11).text_color(tone).child(doing)))
        .when(Boolean(review), (el) => el.child(review)))
      .when(settled, (el) => el.child(div().flex_none().max_w(90).truncate().text_size(11).child(space.name)))
      .when(tab.zoomed, (el) => el.child(div().flex_none().font_family("Geist Mono").text_size(10).text_color(t.dim).child("Z")))
      .when(hovered, (el) => el
        .child(this.small(t, `settle-${tab.id}`, I(tab.settled ? "chevron-left" : "archive"),
          tab.settled ? "Restore this session" : "Settle this session",
          () => run(tab.settled ? "tab.unsettle" : "tab.settle", { id: tab.id })))
        .child(this.small(t, `close-${tab.id}`, "mods/pane/close.svg", "Close this session", () => run("tab.close", { id: tab.id }))))
      .when(!hovered && Boolean(time), (el) => el.child(div().id(`time-${tab.id}`).flex_none().font_family("Geist Mono").text_size(10.5)
        .text_color(working ? t.working : t.dim)
        .tooltip(working ? `Working for ${time}` : `Last change ${time} ago`)
        .child(time)));
  }

  // A session's pull requests, the latest first. A long session has many.
  prUrls(address) {
    return (this.claude?.prs(address) ?? []).slice(-12).reverse();
  }

  // The pull request that matters most in a session, coloured by its review,
  // and how many others it has in each state. A merged one greys out once the
  // person writes again: what comes now is new work. Click opens it.
  review(t, tab, pane) {
    const [pr, ...others] = this.sessionPrs?.of(this.prUrls(pane.terminal)) ?? [];
    if (!pr) return null;
    const words = (one) => `${REVIEW[one.state][0]}${one.state === "waiting" && one.approvals > 0 ? ` · ${one.approvals} approved` : ""}`;
    const past = pr.state === "merged" && this.claude.wrote(pane.terminal) > pr.merged;
    const color = past ? t.dim : REVIEW[pr.state][1](t);
    const rest = ORDER.map((state) => [state, others.filter((one) => one.state === state).length]).filter(([, count]) => count);
    const list = others.slice(0, 6).map((one) => `#${one.number} ${words(one)}`).join(", ");
    return h_flex().id(`review-${tab.id}`).max_w_full().min_w(0).h(16).gap(4).items_center().text_size(11).text_color(color)
      .cursor_pointer().hover((s) => s.opacity(0.75))
      .tooltip([`#${pr.number} ${pr.title}`, `${words(pr)}${past ? " before your last message" : ""}`,
        list && `also ${list}${others.length > 6 ? "…" : ""}`].filter(Boolean).join(" · "))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); exec("open", [pr.url]).catch(() => {}); })
      .child(svg(this.m("pull")).size(11).flex_none())
      .child(div().flex_none().font_family("Geist Mono").text_size(10).child(`#${pr.number}`))
      .child(div().min_w(0).truncate().child(words(pr)))
      .children(rest.map(([state, count]) => h_flex().flex_none().gap(3).ml(3).items_center()
        .child(div().size(5).rounded_full().bg(REVIEW[state][1](t)))
        .child(div().font_family("Geist Mono").text_size(10).text_color(t.dim).child(String(count)))));
  }

  // A branch's pull request with its checks; or, for a project whose branch has
  // none, how many are open.
  pull(t, git, branch, machine, count) {
    const { list, web } = this.pulls?.of(machine ?? null, git.top) ?? { list: [] };
    const pr = list.find((one) => one.branch === branch);
    if (!pr && !(count && list.length)) return null;
    const color = !pr ? t.dim : pr.checks === "bad" ? t.blocked : pr.checks === "wait" ? t.working : pr.checks === "ok" ? t.done : t.muted;
    const words = pr && [`#${pr.number} ${pr.title}`, pr.draft && "draft", { ok: "checks passed", bad: "checks failed", wait: "checks running" }[pr.checks],
      { APPROVED: "approved", CHANGES_REQUESTED: "changes requested", REVIEW_REQUIRED: "needs review" }[pr.review]].filter(Boolean).join(" · ");
    return h_flex().id(`pull-${git.top}-${branch}`).h(18).px(4).flex_none().gap(3).items_center().rounded(5).text_color(color)
      .cursor_pointer().hover((s) => s.bg(t.raised)).tooltip(words ?? `${list.length} open pull request${list.length > 1 ? "s" : ""}`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); exec("open", [pr?.url ?? web]).catch(() => {}); })
      .child(svg(this.m("pull")).size(11).flex_none())
      .child(div().font_family("Geist Mono").text_size(10).child(pr ? `#${pr.number}` : String(list.length)))
      .when(Boolean(pr?.checks), (el) => el.child(div().size(5).rounded_full().bg(color)
        .when(pr.checks === "wait", (dot) => dot.loop("opacity", { from: 0.35, to: 1, period: 1300 }))));
  }

  newIn(space) {
    return () => { run("space.select", { id: space.id }); showWork(); startSession(); };
  }

  // A worktree under its project: its branch, then its sessions.
  tree(t, space, git) {
    const id = `tree-${space.id}`;
    const hovered = this.hovered === id;
    const label = space.named ? space.name : branchOf(space) ?? space.name;
    return h_flex()
      .id(id)
      .h(26)
      .flex_none()
      .pl(26)
      .pr(8)
      .gap(6)
      .rounded(6)
      .items_center()
      .font_family("Geist Mono")
      .text_size(11.5)
      .text_color(space.active ? t.foreground : t.muted)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_hover(this.hover(id))
      .tooltip(`Worktree ${branchOf(space) ?? space.name}`)
      .on_click(() => { run("space.select", { id: space.id }); showWork(); })
      .on_mouse_down("right", () => openOverlay({ mod: "menu", kind: "popup", width: 220, height: 300, props: { tab: "space", target: { id: space.id } } }))
      .child(svg(I("branch")).size(11).flex_none().text_color(t.dim))
      .child(div().flex_1().min_w(0).truncate().child(label))
      .when(!hovered && Boolean(git), (el) => {
        const chip = this.pull(t, git, branchOf(space), space.machine, false);
        return chip ? el.child(chip) : el;
      })
      .when(hovered, (el) => el.child(this.small(t, `tree-new-${space.id}`, I("plus"), "New session in this worktree", this.newIn(space))));
  }

  // A project's own row. Drag it to reorder; the chevron folds it.
  project(t, group, tabs, colors, unavailable, held) {
    const { main, id } = group;
    const folded = held || this.folded.has(id);
    const hovered = !this.drag?.on && this.hovered === id;
    const active = main?.active || (folded && group.trees.some((space) => space.active));
    const machine = (main ?? group.trees[0]).machine;
    const on = main ? branchOf(main) : null;
    const branch = !folded && on !== "main" && on !== "master" ? on : null;
    const fold = (cx) => this.fold(id, cx);
    return h_flex()
      .id(id)
      .relative()
      .h(40)
      .flex_none()
      .pl(4)
      .pr(8)
      .gap(8)
      .rounded(6)
      .items_center()
      .text_size(13)
      .font_medium()
      .text_color(active ? t.foreground : t.muted)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_hover(this.hover(id))
      .when(Boolean(held), (el) => el.cursor_grabbing())
      .on_mouse_down("left", (e) => {
        const zoom = settings().zoom ?? 1;
        this.drag = { id, at: e.position, grab: (e.local_position?.y ?? 20) / zoom, on: false, top: 0, out: false,
          click: () => { if (main) { run("space.select", { id: main.id }); showWork(); } else this.fold(id, this.cx); } };
      })
      .on_mouse_down("right", () => openOverlay({ mod: "gx7-project", kind: "popup", width: 268, height: 500,
        props: { key: group.key, name: group.plain, top: group.git?.top ?? null, machine: machine ?? null, space: main?.id ?? null } }))
      .child(this.small(t, `fold-${id}`, I(folded ? "chevron-right" : "chevron-down"), folded ? "Show sessions" : "Hide sessions", fold).ml(-2).mr(-4))
      .child(this.mark(group.name, colors[id] ?? COLORS[0], this.logos.get(group.git?.repo), 26, group.look.icon))
      .child(div().flex_1().min_w(0).truncate().child(group.name))
      .when(Boolean(machine), (el) => el.child(h_flex().id(`machine-${id}`).flex_none().gap(4).items_center()
        .child(div().font_family("Geist Mono").text_size(10).text_color(t.dim).max_w(64).truncate().child(machine))
        .when(unavailable.has(machine), (off) => off.tooltip(`${machine} is not answering`)
          .child(div().size(5).rounded_full().bg(t.blocked)))))
      .when(Boolean(branch) && !hovered, (el) => el.child(h_flex().flex_none().gap(3).items_center()
        .child(svg(I("branch")).size(10).flex_none().text_color(t.dim))
        .child(div().font_family("Geist Mono").text_size(10).text_color(t.dim).max_w(80).truncate().child(branch))))
      .when(Boolean(group.git) && !hovered, (el) => {
        const chip = this.pull(t, group.git, on, machine, true);
        return chip ? el.child(chip) : el;
      })
      .child(this.counts(t, tabs, folded))
      .when(hovered && main !== null, (el) => el.child(this.small(t, `new-${id}`, I("plus"), "New session in this project", this.newIn(main))));
  }

  projects(t, list) {
    const unavailable = new Set(machines().filter((machine) => machine.layout === "unavailable").map((machine) => machine.name));
    const lead = new Map();
    for (const pane of panes()) if (pane.terminal && !lead.has(pane.tab)) lead.set(pane.tab, pane);
    // The agent in a split names the session, wherever its pane is.
    for (const pane of panes()) if (pane.program?.agent && !lead.get(pane.tab)?.program?.agent) lead.set(pane.tab, pane);
    this.resting = 0; // sessions on a coffee break, each at its own point of it
    this.reports = new Map(terminals().map((terminal) => [terminal.address, terminal.report]));
    const all = this.inLandedOrder(this.groups(list, lead, this.cx));
    const custom = shared("gx7.custom") ?? {};
    for (const group of all) {
      this.findLogo(group.git, this.cx);
      group.key = group.git?.repo ?? group.id;
      group.plain = group.name;
      group.look = custom[group.key] ?? {};
      group.name = group.look.name ?? group.name;
    }
    this.pulls ??= new Pulls();
    if (!checking()) this.pulls.look(all.filter((group) => group.git).map((group) => ({ machine: (group.main ?? group.trees[0]).machine ?? null, top: group.git.top })), this.cx);
    const given = this.colors([...all.map((group) => group.id), ...list.flatMap((space) => space.tabs.map((tab) => tab.id))],
      new Set(agents().filter(isClaude).map((agent) => agent.tab)));
    const colors = { ...given };
    for (const group of all) if (group.look.color) colors[group.id] = group.look.color;
    // What the other GX7 mods need to know about each project.
    const known = all.map((group) => ({ id: group.id, key: group.key, name: group.name, sound: group.look.sound ?? null, color: colors[group.id] ?? COLORS[0],
      logo: group.look.icon?.image ?? this.logos.get(group.git?.repo) ?? null, emoji: group.look.icon?.emoji ?? null, top: group.git?.top ?? null, machine: (group.main ?? group.trees[0]).machine,
      spaces: [...(group.main ? [group.main] : []), ...group.trees].map((space) => space.id) }));
    if (!checking() && this.known && JSON.stringify(shared("gx7.projects")) !== JSON.stringify(known)) setShared("gx7.projects", known);
    const members = (group) => [...(group.main ? [group.main] : []), ...group.trees];
    const current = all.find((group) => members(group).some((space) => space.active));
    const shown = this.mine && current ? [current] : all;
    const away = (space, tab) => tab.settled && !(tab.active && space.active) && tab.status !== "blocked" && tab.status !== "done";
    const rows = [this.needs(t, lead, colors), this.section(t, "Projects", "projects", null,
      h_flex().flex_none().gap(2).items_center()
        .child(this.small(t, "projects-filter", this.m("filter"), this.mine ? "Showing this project: click for all" : "Showing every project: click for this one", (cx) => {
          this.mine = !this.mine;
          localStorage.setItem("gx7.mine", this.mine ? "1" : "0");
          cx.notify();
        }).when(this.mine, (el) => el.text_color(t.accent)))
        .child(this.small(t, "projects-new", I("plus"), "Open a project", () => openOverlay({ mod: "gx7-open", kind: "popup", width: 320, height: 460 }))))];
    const settled = [];
    const order = [];
    const cards = [];
    const dragged = this.drag?.on ? shown.find((group) => group.id === this.drag.id) : null;
    if (this.drag?.on && !dragged) this.drag = null; // it closed meanwhile
    for (const group of shown) {
      const color = colors[group.id] ?? COLORS[0];
      const open = (space) => space.tabs.filter((tab) => !away(space, tab));
      const tabs = members(group).flatMap(open);
      for (const space of members(group)) for (const tab of space.tabs) if (away(space, tab)) settled.push([space, tab]);
      order.push(...tabs.map((tab) => tab.id));
      // A card in the project's colour, with a line joining its sessions.
      const held = group === dragged;
      const card = v_flex().rounded(10).bg(blend(color, held ? 0.2 : 0.07)).border_1().border_color(blend(color, held ? 0.75 : 0.2)).overflow_hidden()
        .child(this.project(t, group, tabs, colors, unavailable, held));
      cards.push({ group, card, color });
      if (held || this.folded.has(group.id)) continue;
      const inside = [];
      if (group.main) for (const tab of open(group.main)) inside.push(this.session(t, group.main, tab, lead, 21, false, colors));
      for (const space of group.trees) {
        inside.push(this.tree(t, space, group.git));
        for (const tab of open(space)) inside.push(this.session(t, space, tab, lead, 32, false, colors));
      }
      card.child(v_flex().relative().pb(4).gap(1)
        .children(inside)
        .child(div().absolute().left(15).top(0).bottom(10).w(2).rounded_full().bg(blend(color, 0.45))));
    }
    rows.push(this.cards(t, cards, members));
    if (settled.length) {
      rows.push(this.section(t, `Settled · ${settled.length}`, "settled", (cx) => this.fold("settled", cx), null));
      if (!this.folded.has("settled")) for (const [space, tab] of settled) rows.push(this.session(t, space, tab, lead, 8, true, colors));
    }
    // Next and previous agent follow this list.
    const place = new Map(order.map((id, i) => [id, i]));
    setAgentOrder(agents().filter((a) => place.has(a.tab)).sort((a, b) => place.get(a.tab) - place.get(b.tab)).map((a) => a.address));
    return v_flex().children(rows);
  }

  // The projects' cards. While one is dragged they are placed by hand: it
  // follows the pointer and the others slide to open its place.
  cards(t, cards, members) {
    const machine = ({ group }) => members(group)[0].machine ?? null;
    const drag = this.drag?.on ? this.drag : null;
    const height = ({ group }) => this.heights[group.id] ?? SLOT;
    const slot = ({ group, card }) => div().id(`card-${group.id}`).w_full().child(card)
      .on_size_change((size) => { if (this.drag?.id !== group.id || !this.drag.on) this.heights[group.id] = size.height / (settings().zoom ?? 1); });
    const area = v_flex().id("gx7-projects").relative().w_full().flex_none().mb(GAP)
      .on_window_mouse_move((e, cx) => this.dragMove(e, cards.length, cx))
      .on_window_mouse_up("left", (_e, cx) => this.dragEnd(cards, members, cx));
    if (!drag) return area.gap(GAP).children(cards.map(slot));

    const from = cards.findIndex(({ group }) => group.id === drag.id);
    const mine = cards[from];
    const others = cards.filter((one) => one !== mine);
    // Only among the projects of its own machine.
    const same = others.map((one, i) => (machine(one) === machine(mine) ? i : -1)).filter((i) => i !== -1);
    const heights = others.map(height);
    drag.to = drag.out || !same.length ? from : slotAt(drag.top, heights, same[0], same.at(-1) + 1);
    drag.from = from;
    // The first frame is the list as it was, so the cards have where to slide from.
    const room = drag.drawn ? SLOT : height(mine);
    const place = drag.drawn ? drag.to : from;
    drag.drawn = true;
    const free = tops(heights);
    const end = free.at(-1);
    const move = { duration: 160, easing: "ease-out" };
    return area.h(end + room)
      .child(div().id("gx7-slot").absolute().left(0).right(0).top(free[place]).h(SLOT).rounded(10)
        .border_1().border_dashed().border_color(blend(mine.color, 0.6)).bg(blend(mine.color, 0.12)).transition("top", move))
      .children(others.map((one, i) => slot(one).absolute().left(0).right(0)
        .top(free[i] + (i >= place ? room + GAP : 0)).transition("top", move)))
      .child(div().id("gx7-held").absolute().left(0).right(0).top(Math.max(-8, Math.min(end + 8, drag.top))).rounded(10).shadow_lg()
        .opacity(drag.out ? 0.5 : 1).cursor_grabbing().child(mine.card));
  }

  dragMove(e, count, cx) {
    const drag = this.drag;
    if (!drag) return;
    // Released outside the window: nothing said so until now.
    if (e.pressed_button !== "left") { this.drag = null; cx.notify(); return; }
    if (count < 2) return;
    if (!drag.on) {
      if (Math.hypot(e.position.x - drag.at.x, e.position.y - drag.at.y) < 5) return;
      drag.on = true;
      this.autoScroll(cx);
    }
    drag.top = e.local_position.y / (settings().zoom ?? 1) - drag.grab;
    drag.scrolled = this.scroll.offset().y;
    // Far to the side is a change of mind: let go there and nothing moves.
    drag.out = e.local_position.x < -90 || e.local_position.x > e.bounds.width + 90;
    cx.notify();
  }

  // Near the top or bottom of the list, keeps it scrolling; and whoever scrolls
  // it, the held card stays under the pointer.
  autoScroll(cx) {
    const drag = this.drag;
    cx.spawn(async (cx) => {
      while (this.drag === drag) {
        await cx.sleep(30);
        if (this.drag !== drag) return;
        const at = this.scroll.offset().y;
        const view = this.scroll.viewport_size().height;
        const moved = at - (drag.scrolled ?? at);
        drag.scrolled = at;
        drag.top += moved;
        const y = drag.view;
        const step = drag.out || y === undefined ? 0 : y < 44 ? -Math.ceil((44 - Math.max(y, 0)) / 4) : y > view - 44 ? Math.ceil((44 - Math.max(view - y, 0)) / 4) : 0;
        const edge = step < 0 ? at + step : at + view + step;
        if (step && edge >= 0 && edge <= this.scroll.content_size().height) {
          this.reveal = edge;
          this.scroll.scroll_to_item(1);
          cx.notify();
        } else if (moved) cx.notify();
      }
    });
  }

  dragEnd(cards, members, cx) {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    this.reveal = 0;
    cx.notify();
    if (!drag.on) { drag.click(); return; }
    if (drag.out || drag.to === undefined || drag.to === drag.from) return;
    const from = cards.findIndex(({ group }) => group.id === drag.id);
    if (from === -1) return;
    const [mine] = cards.splice(from, 1);
    cards.splice(drag.to, 0, mine);
    const ids = members(mine.group).map((space) => space.id);
    const machine = members(mine.group)[0].machine ?? null;
    const next = cards[drag.to + 1]?.group;
    const before = next && (members(next)[0].machine ?? null) === machine ? members(next)[0].id : null;
    const last = spaces().filter((space) => (space.machine ?? null) === machine).at(-1).id;
    for (const move of moves(spaces().map((space) => space.id), ids, before, last)) run("space.move", move);
    const landed = this.landed = { ids: cards.map(({ group }) => group.id), until: Date.now() + 1500 };
    cx.spawn(async (cx) => {
      await cx.sleep(1600);
      if (this.landed === landed) { this.landed = null; cx.notify(); }
    });
  }

  // A drop shows at once; Herdr's own order takes over when it arrives.
  inLandedOrder(groups) {
    const ids = this.landed?.ids;
    if (!ids) return groups;
    if (Date.now() > this.landed.until || groups.length !== ids.length || groups.every((group, i) => group.id === ids[i])) {
      this.landed = null;
      return groups;
    }
    return groups.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  }

  foot(t, compact) {
    const name = home().split(/[\\/]/).filter(Boolean).pop() ?? "you";
    const needing = agents().filter((a) => a.status === "blocked" || a.status === "done").length;
    const gear = div()
      .id("gx7-settings")
      .size(26)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(6)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip("Settings")
      .on_click(() => run("app.settings"))
      .child(svg(I("settings")).size(compact ? RAIL_ICON_SIZE : 15))
      .when(Boolean(updates()?.app?.ready), (el) => el.relative().child(div().absolute().top(3).right(3).size(5).rounded_full().bg(t.accent)));
    if (compact) {
      const unfold = div()
        .id("gx7-unfold")
        .size(26)
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(6)
        .text_size(RAIL_ICON_SIZE)
        .text_color(t.dim)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Show the sidebar")
        .on_click(toggleRail)
        .child("«");
      return v_flex().size_full().items_center().justify_center().gap(2).pb(4)
        .child(unfold)
        .child(gear);
    }
    return h_flex().size_full().items_center().gap(9).px(10)
      .child(div().size(22).flex_none().rounded_full().bg(t.ansi6).flex().items_center().justify_center()
        .text_size(11).font_semibold().text_color("#08120f").child([...name][0]?.toUpperCase() ?? "?"))
      .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(t.muted).child(name))
      .when(needing > 0, (el) => el.child(div().size(6).flex_none().rounded_full().bg(t.accent)))
      .child(gear);
  }

  render(cx) {
    this.cx = cx;
    const t = theme();
    const compact = rail();
    const part = props()?.part ?? "list";
    if (part === "head") return v_flex().size_full().bg(t.chrome).child(this.head(t, compact));
    if (part === "top") return v_flex().size_full().bg(t.canvas).child(this.top(t));
    if (part === "nav") return v_flex().size_full().bg(t.chrome).px(compact ? 0 : 8).child(this.navPart(t, compact));
    if (part === "foot") return v_flex().size_full().bg(t.chrome).child(this.foot(t, compact));
    return v_flex()
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .px(compact ? 0 : 8)
      .pb(8)
      .child(v_flex()
        .id("gx7-sidebar-scroll")
        .flex_1()
        .min_h(0)
        .relative()
        .on_window_mouse_move((e) => { if (this.drag) this.drag.view = e.local_position.y / (settings().zoom ?? 1); })
        .overflow_y_scrollbar()
        .track_scroll(this.scroll)
        .child(this.workstreams(t, compact))
        // What autoScroll brings into view: a point past the edge.
        .child(div().absolute().left(0).top(this.reveal ?? 0).size(1)));
  }
}
