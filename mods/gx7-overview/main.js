// Every agent at once. As a graph: projects, sessions and the subagents they
// sent out. As cards: a tile each, with the end of what its terminal shows, the
// ones waiting for the person first. A click goes to the session.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { checking, hc, layout, openOverlay, run, theme, window } from "herdr";
import { Graph } from "./graph.js";
import { readSubagents } from "./subagents.js";
import { ago, glyph, goTo, projectMark, sessions, tone } from "./look.js";

const TILE = 400; // the narrowest a tile gets
const GAP = 12;
const LINES = 11;
const RANK = { blocked: 0, done: 1, working: 2 };
const WORDS = { blocked: "needs you", done: "finished", working: "working" };

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}
const showing = () => find(layout(), "main-stack")?.active === "overview";

// The last lines worth reading: without the prompt box agents keep at the
// bottom (from the rule above it down), blank runs or rules.
function tail(text) {
  let lines = text.split("\n").map((line) => line.replace(/\s+$/, ""));
  const rules = lines.flatMap((line, i) => (/^\s*[─━╭╰]{8,}/.test(line) ? [i] : []));
  const box = rules.at(-2);
  if (box !== undefined && lines.length - box < 16) lines = lines.slice(0, box);
  // Pictures in a terminal are private characters, and frames say nothing here.
  return lines.filter((line) => line && !/[\u{F0000}-\u{10FFFF}]/u.test(line) && !/^\s*[─━╭╰][─━]{8,}/.test(line)).slice(-LINES);
}

export default class GX7Overview extends View {
  init(_props, cx) {
    this.tails = new Map();
    this.subagents = new Map();
    this.graph = new Graph();
    this.mode = localStorage.getItem("gx7.overview") === "cards" ? "cards" : "graph";
    if (checking()) return;
    const read = (cx) => {
      if (this.reading || !showing() || window()?.visible === false) return;
      this.reading = true;
      cx.spawn(async (cx) => {
        let changed = false;
        const subagents = await readSubagents().catch(() => this.subagents);
        const plain = JSON.stringify([...subagents]);
        if (plain !== this.plain) { this.plain = plain; this.subagents = subagents; changed = true; }
        const live = this.mode === "cards" ? sessions().map((session) => session.address) : [];
        await Promise.all(live.map(async (address) => {
          const r = await hc(["read", address]).catch(() => null);
          if (!r || r.code !== 0) return;
          const lines = tail(r.stdout);
          if (lines.join("\n") === this.tails.get(address)?.join("\n")) return;
          this.tails.set(address, lines);
          changed = true;
        }));
        if (this.mode === "cards") for (const address of this.tails.keys()) if (!live.includes(address)) this.tails.delete(address);
        this.reading = false;
        if (changed) cx.notify();
      });
    };
    this.read = read;
    cx.timer.every(2000, read);
  }

  // Draws frames while the graph moves, and stops with it.
  wake(cx) {
    if (this.awake || checking()) return;
    this.awake = true;
    cx.spawn(async (cx) => {
      try {
        // This is called while drawing, where asking for another frame throws:
        // the first step waits until that is over.
        await cx.sleep(1);
        while (this.mode === "graph" && showing() && window()?.visible !== false && this.graph.tick()) {
          this.frame = true;
          cx.notify();
          await cx.sleep(this.graph.moving ? 24 : 50);
        }
      } finally {
        this.awake = false;
      }
    });
  }

  tile(t, session, width) {
    const color = tone(t, session.status);
    const waiting = session.status === "blocked";
    const lines = this.tails.get(session.address);
    return v_flex().id(`ov-${session.address}`).w(width).h(262).flex_none().rounded(10).overflow_hidden()
      .bg(t.background.slice(0, 7)).border_1().border_color(waiting ? t.blocked : `${session.color}66`)
      .cursor_pointer().hover((s) => s.border_color(waiting ? t.blocked : session.color)).tooltip("Go to this session")
      .on_click(() => goTo(session))
      .child(h_flex().h(50).flex_none().px(11).gap(10).items_center().bg(`${waiting ? t.blocked.slice(0, 7) : session.color}26`)
        .child(glyph(session, 30))
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(div().w_full().truncate().text_size(13).font_medium().text_color(t.foreground).child(session.name))
          .child(h_flex().gap(5).items_center().min_w(0)
            .child(projectMark(session.project, 13, "mods/gx7-overview/house.svg"))
            .child(div().min_w(0).truncate().text_size(11).text_color(t.muted).child(session.project.name))))
        .child(h_flex().h(20).px(8).gap(6).flex_none().items_center().rounded_full().bg(t.background.slice(0, 7)).text_size(10.5).text_color(color)
          .child(div().size(6).rounded_full().bg(color).when(session.status === "working", (el) => el.loop("opacity", { from: 0.3, to: 1, period: 1300 })))
          .child(div().child(WORDS[session.status] ?? "ready"))
          .when(Boolean(session.since), (el) => el.child(div().font_family("Geist Mono").text_color(t.dim).child(ago(session.since))))))
      .child(v_flex().flex_1().min_h(0).px(12).py(9).justify_end().overflow_hidden()
        .font_family("Geist Mono").text_size(10.5).text_color(t.muted)
        .children((lines?.length ? lines : [lines ? "Nothing on screen yet" : "Reading…"]).map((line, i) => div().id(`l-${i}`).w_full().flex_none().h(16).truncate().child(line))))
      .child(h_flex().h(28).flex_none().px(12).items_center().border_t(1).border_color(t.border)
        .child(div().w_full().truncate().text_size(11).text_color(session.status === "working" || waiting ? color : t.dim).child(session.doing)));
  }

  render(cx) {
    const t = theme();
    // Read at once on arrival, not at the next tick.
    const now = showing();
    if (now && !this.was && !checking()) cx.spawn(async (cx) => { this.read(cx); });
    this.was = now;
    const list = sessions().sort((a, b) => (RANK[a.status] ?? 3) - (RANK[b.status] ?? 3) || (b.since ?? 0) - (a.since ?? 0));
    // A frame of the graph only moves it; twice a second it looks at the agents.
    if (this.mode === "graph" && now) {
      if (!this.frame || Date.now() - (this.updated ?? 0) > 500) { this.graph.update(list, this.subagents); this.updated = Date.now(); }
      this.frame = false;
      if (this.graph.moving && window()?.visible === false) this.graph.jump();
      if (this.graph.moving || this.graph.busy) this.wake(cx);
    }
    const subs = [...this.subagents.values()].flat();
    const running = subs.filter((sub) => sub.state === "running").length;
    const width = (this.width ?? 1000) - 40;
    const columns = Math.max(1, Math.min(4, Math.floor((width + GAP) / (TILE + GAP))));
    const each = Math.floor((width - GAP * (columns - 1)) / columns);
    const count = (status) => list.filter((session) => session.status === status).length;
    const word = (status, text) => {
      const n = count(status);
      return n ? [h_flex().gap(6).items_center().child(div().size(6).rounded_full().bg(tone(t, status))).child(div().child(`${n} ${text}`))] : [];
    };
    return v_flex().size_full()
      .on_size_change((size, cx) => { if (this.width !== size.width) { this.width = size.width; cx.notify(); } })
      .child(h_flex().h(62).flex_none().px(20).gap(16).items_center()
        .child(div().text_size(20).text_color("#f2f2f2").child("Overview"))
        .child(h_flex().gap(14).items_center().text_size(12).text_color(t.muted)
          .children([...word("blocked", "need you"), ...word("done", "finished"), ...word("working", "working")])
          .when(subs.length > 0, (el) => el.child(h_flex().gap(6).items_center().child(svg("mods/gx7-overview/robot.svg").size(13).text_color(running ? t.working : t.dim))
            .child(div().child(running ? `${running} subagent${running > 1 ? "s" : ""} running` : `${subs.length} subagent${subs.length > 1 ? "s" : ""} so far`)))))
        .child(div().flex_1())
        .child(h_flex().h(26).rounded(7).border_1().border_color(t.border).bg(t.background.slice(0, 7)).overflow_hidden().children(["graph", "cards"].map((mode) => div().id(`ov-${mode}`)
          .h_full().px(10).flex().items_center().text_size(11.5).text_color(this.mode === mode ? t.foreground : t.dim).when(this.mode === mode, (el) => el.bg(t.selected))
          .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { this.mode = mode; localStorage.setItem("gx7.overview", mode); this.read(cx); cx.notify(); })
          .child(mode === "graph" ? "Graph" : "Cards"))))
        .child(h_flex().id("ov-list").h(26).px(9).gap(6).items_center().rounded(7).border_1().border_color(t.border).bg(t.background.slice(0, 7))
          .text_size(11.5).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Agents as a list, with search")
          .on_click(() => openOverlay({ mod: "agents", kind: "dialog", width: 420, height: 560 }))
          .child(svg("mods/workspace-chrome/search.svg").size(12)).child(div().child("Search"))))
      .when(this.mode === "graph" && list.length > 0, (el) => el.child(div().flex_1().min_h(0).w_full().child(this.graph.render(t, (cx) => this.wake(cx)))))
      .when(this.mode === "cards" || !list.length, (el) => el.child(v_flex().id("ov-grid").flex_1().min_h(0).overflow_y_scrollbar().px(20).pb(20)
        .when(!list.length, (el) => el.child(v_flex().size_full().items_center().justify_center().gap(12)
          .child(div().text_size(13).text_color(t.muted).child("No agents running"))
          .child(div().id("ov-new").px(12).py(6).rounded(7).bg(t.solid).text_color(t.solid_foreground).text_size(12.5).cursor_pointer()
            .on_click(() => run("layout.select", { stack: "main-stack", child: "home" })).child("Start one"))))
        .child(h_flex().flex_wrap().gap(GAP).children(list.map((session) => this.tile(t, session, each))))));
  }
}
