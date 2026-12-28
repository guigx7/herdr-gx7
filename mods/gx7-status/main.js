// The bottom line: where this workstream lives, its branch, the agents, the
// side panels, and the key that opens the palette. Quiet enough to read as a
// footnote.

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { Sounds } from "./sounds.js";
import { readUsage, usageMeters } from "./usage.js";
import { Terminals, find, project, scriptButtons, setOf, terminalBar } from "./terminals.js";
import { checking, spaces, agents, theme, run, window, keys, layout, openOverlay, nextCommand, shared, setShared, props, panes } from "herdr";

const I = (name) => `mods/workspace-chrome/${name}.svg`;

// Agents waiting for the person: questions first, then the longest wait.
function waitingAgents() {
  return agents().filter((a) => a.status === "blocked" || a.status === "done")
    .sort((a, b) => (a.status === "blocked" ? 0 : 1) - (b.status === "blocked" ? 0 : 1) || (a.since ?? Infinity) - (b.since ?? Infinity));
}

// What a terminal keeps beside an open file.
const TERMINAL_WIDTH = 460;

// A space's branch. Herdr names the focused pane's, which a mod pane (a file
// beside the session) hasn't: then it is the branch of a terminal there.
const branchOf = (space) => space?.branch ?? panes().find((p) => p.branch && space?.tabs.some((tab) => tab.id === p.tab))?.branch ?? null;

export default class GX7Status extends View {
  init(_props, cx) {
    this.terminals = new Terminals();
    if (checking() || props()?.part === "terminals") return;
    const look = (cx) => cx.spawn(async (cx) => {
      this.usage = await readUsage().catch(() => null);
      cx.notify();
    });
    look(cx);
    cx.timer.every(60000, look);
    const sounds = new Sounds();
    cx.timer.every(700, () => sounds.look());
    // Herdr delivers commands only to visible mods, so listen outside the sidebar.
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand().catch(() => null);
        if (command === null) return;
        if (await this.terminals.command(cx, command).catch((e) => { console.log(`gx7 terminals: ${e}`); return true; })) continue;
        if (command === "next-attention") {
          const queue = waitingAgents();
          const next = queue[(queue.findIndex((a) => a.focused) + 1) % queue.length];
          if (!next) continue;
          run("agent.focus", { terminal: next.address });
          run("layout.select", { stack: "main-stack", child: "work" });
          continue;
        }
        if (command === "find-file") {
          run("layout.select", { stack: "panel-body", child: "files" });
          run("layout.show", { id: "panel" });
          // Files hears it once it is on screen.
          await cx.sleep(150);
          run("gx7-files.search");
          continue;
        }
        if (command !== "toggle-sidebar") continue;
        if (find(layout(), "sidebar")?.hidden) {
          run("layout.show", { id: "sidebar" });
        } else {
          run("gx7-sidebar.toggle");
        }
      }
    });
  }

  // A file open in Files takes the room, leaving the terminal a narrow column;
  // closing it, or leaving Files, gives the panel its own width back.
  fitPanel(panel, body) {
    if (checking() || !panel || !this.width) return;
    const before = shared("gx7.files.width");
    const wide = Boolean(shared("gx7.files.open")) && !panel.hidden && body?.active === "files";
    if (wide && typeof before !== "number") {
      setShared("gx7.files.width", panel.size?.px ?? 300);
      run("layout.resize", { id: "panel", px: Math.max(panel.size?.px ?? 300, Math.round(this.width - TERMINAL_WIDTH)) });
    } else if (!wide && typeof before === "number") {
      setShared("gx7.files.width", null);
      run("layout.resize", { id: "panel", px: before });
    }
  }

  // The focused terminal's border in its session's colour. A layout has one
  // focus colour for every pane, so it changes with the tab on screen. Only
  // for layouts that ask: `"props": { "border": "session" }` on this bar.
  tintBorder(root, draft, tab) {
    if (props()?.border !== "session" || !tab) return;
    // An agent waiting for an answer turns the whole edge to the alert colour.
    const status = spaces().find((s) => s.active)?.tabs.find((item) => item.id === tab)?.status;
    const color = status === "blocked" ? theme().blocked.slice(0, 7) : shared("gx7.palette")?.[tab];
    const line = find(root, "work")?.content?.pane?.focus;
    if (!color || !line || line.color === color) return;
    find(draft(), "work").content.pane.focus.color = color;
    const card = find(draft(), "term-panel");
    if (card?.focus?.border) card.focus.border.color = color;
  }

  // A faint light in the project's colour behind the translucent panels, for
  // layouts that ask: `"props": { "glow": true }`.
  glow(root, draft) {
    if (!props()?.glow) return;
    const space = spaces().find((s) => s.active)?.id;
    const color = (shared("gx7.projects") ?? []).find((p) => p.spaces.includes(space))?.color;
    const wanted = color ? { gradient: [`${color}3d`, `${color}00`], angle: 200 } : null;
    if (wanted && JSON.stringify(root.background) !== JSON.stringify(wanted)) draft().background = wanted;
  }

  // One layout write for everything that differs, and never the same twice.
  syncLayout(root, tab, atHome, cx) {
    if (checking()) return;
    let next = null;
    const draft = () => next ??= JSON.parse(JSON.stringify(root));
    this.terminals.prune();
    this.tintBorder(root, draft, tab);
    this.glow(root, draft);
    this.terminals.place(root, draft, atHome, cx);
    const wanted = next && JSON.stringify(next);
    if (wanted && wanted !== this.wanted) run("layout.set", { layout: next });
    this.wanted = wanted;
  }

  // The palette key as actually bound, not a hardcoded one.
  hint() {
    const mac = window()?.platform === "macos";
    const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
    const bound = keys().find((k) => k.section === "global" && k.action === "app.palette");
    const parts = bound && bound.keys.endsWith("--") ? [...bound.keys.slice(0, -2).split("-"), "-"] : bound?.keys.split("-");
    const key = parts && parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("");
    return key ? `${key}  commands` : "commands";
  }

  // A side panel: the same switch the tab bar offers, as a quiet word here.
  panel(t, id, label, icon, open, active) {
    return h_flex()
      .id(`status-${id}`)
      .h_full()
      .px(8)
      .gap(5)
      .flex_none()
      .items_center()
      .text_size(10.5)
      .text_color(open && active ? t.foreground : t.dim)
      .when(open && active, (el) => el.bg(t.selected))
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(`${label} panel`)
      .on_click(() => {
        if (open && active) {
          run("layout.hide", { id: "panel" });
          return;
        }
        run("layout.select", { stack: "panel-body", child: id });
        run("layout.show", { id: "panel" });
      })
      .child(svg(icon).size(12).flex_none().text_color(t.dim))
      .child(div().child(label));
  }

  // The project's terminals: how many, and whether the panel shows.
  terminalSwitch(t, root) {
    const p = project();
    const set = p && setOf(p.key);
    const on = Boolean(find(root, "term-panel") && !find(root, "term-panel").hidden);
    const count = set?.groups.flat().length ?? 0;
    return h_flex().id("status-terminal").h_full().px(8).gap(5).flex_none().items_center().text_size(10.5)
      .text_color(on ? t.foreground : t.dim).when(on, (el) => el.bg(t.selected))
      .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip("Terminal panel (⌃` or ⌘J)").on_click(() => run("gx7-status.term-panel"))
      .child(svg(I("terminal")).size(12).flex_none().text_color(t.dim))
      .child(div().child(count ? `Terminal ${count}` : "Terminal"));
  }

  render(cx) {
    if (props()?.part === "terminals") return terminalBar();
    const t = theme();
    const space = spaces().find((s) => s.active);
    const list = agents();
    const needs = list.filter((a) => a.status === "blocked" || a.status === "done").length;
    const working = list.filter((a) => a.status === "working").length;
    const root = layout();
    const place = find(root, "main-stack")?.active; // "work", "home" or "overview"
    const atHome = place !== undefined && place !== "work";
    const tab = space?.tabs.find((item) => item.active)?.id;
    // This bar stays visible while Home is hidden, so it also sees native tab changes.
    if (atHome && this.atHome && tab && tab !== this.tab) {
      run("layout.select", { stack: "main-stack", child: "work" });
    } else if (place === "home" && this.place !== "home") {
      run("gx7-home.focus");
    }
    this.atHome = atHome;
    this.place = place;
    this.tab = tab;
    const panel = find(root, "panel");
    const body = find(root, "panel-body");
    const open = Boolean(panel && !panel.hidden);
    this.fitPanel(panel, body);
    this.syncLayout(root, tab, atHome, cx);
    return h_flex()
      .size_full()
      .on_size_change((size, cx) => {
        if (this.width === size.width) return;
        this.width = size.width;
        cx.notify();
      })
      .px(16)
      .gap(14)
      .items_center()
      .bg(t.canvas)
      .text_size(11.5)
      .text_color(t.dim)
      .child(h_flex().flex_1().min_w(0).gap(12).items_center().font_family("Geist Mono").text_size(10.5)
        .child(h_flex().id("status-machine").min_w(0).gap(6).items_center().tooltip(space?.machine ?? "This computer")
          .child(svg(space?.machine ? I("server") : I("monitor")).size(12).flex_none().text_color(t.dim))
          .child(div().min_w(0).truncate().child(space?.machine ?? "This computer")))
        .when(Boolean(branchOf(space)), (el) => el.child(h_flex().id("status-branch").min_w(0).gap(6).items_center().tooltip(branchOf(space))
          .child(svg(I("branch")).size(12).flex_none().text_color(t.dim))
          .child(div().min_w(0).truncate().child(branchOf(space))))))
      .when(!open || !find(root, "term-panel") || find(root, "term-panel").hidden, (el) => {
        const scripts = find(root, "term-panel") && scriptButtons(t, 2);
        return scripts ? el.child(div().flex_none().child(scripts)) : el;
      })
      .when(Boolean(this.usage), (el) => el.child(usageMeters(t, this.usage)))
      .child(h_flex().id("status-agents").flex_none().gap(6).items_center().cursor_pointer()
        .hover((s) => s.text_color(t.muted))
        .tooltip("Agents, with their state and pins")
        .on_click(() => openOverlay({ mod: "agents", kind: "dialog", width: 420, height: 560 }))
        .child(div().size(5).rounded_full().bg(needs ? t.accent : working ? t.working : t.input)
          .when(!needs && working > 0, (el) => el.loop("opacity", { from: 0.35, to: 1, period: 1300 })))
        .child(div().font_family("Geist Mono").text_size(10.5).child(`${list.length} ${list.length === 1 ? "agent" : "agents"}`))
        .when(needs > 0, (el) => el.child(div().text_color(t.accent).child(`· ${needs} need attention`))))
      .child(h_flex().flex_none().h(20).rounded(6).border_1().border_color(t.border).overflow_hidden()
        .child(this.panel(t, "files", "Files", "mods/files/file.svg", open, body?.active === "files"))
        .child(this.panel(t, "changes", "Changes", "mods/workspace-chrome/git-compare.svg", open, body?.active === "changes"))
        .when(Boolean(find(root, "term-panel")), (el) => el.child(this.terminalSwitch(t, root))))
      .child(div().id("gx7-palette").flex_none().cursor_pointer().hover((s) => s.text_color(t.muted)).on_click(() => run("app.palette")).child(this.hint()));
  }
}
