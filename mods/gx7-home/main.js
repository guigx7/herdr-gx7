// The home screen: the mark, the question, and a composer that starts a
// session. Enter in the box starts it; the pill picks the agent, the chip
// picks the folder, and both fall back to the workstream's own.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea } from "gpui-base";
import { checking, run, theme, spaces, machines, focused, knownAgents, pickFolder, nextCommand, openOverlay, shared, setShared, panes } from "herdr";
import { ago, goTo, person, projectMark, sessions, tone } from "./look.js";

const I = (name) => `mods/workspace-chrome/${name}.svg`;

// A session's name from its first words, so the sidebar and the tab read well.
function shortName(text) {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const line = words.slice(0, 6).join(" ");
  return line.length > 44 ? `${line.slice(0, 43)}…` : line;
}


export default class GX7Home extends View {
  init(_props, cx) {
    this.folder = null;
    this.input = TextareaState.new({ placeholder: "What should we work on?", rows: 2 });
    this.input.set_auto_grow(2, 6);
    this.input.set_soft_wrap(true);
    this.input.on("submit", (_e, cx) => this.submit(cx));
    if (checking()) return;
    this.input.focus();
    cx.timer.every(20000, (cx) => cx.notify()); // the clock and the ages
    cx.spawn(async () => {
      for (;;) {
        if (await nextCommand() === "focus") this.input.focus();
      }
    });
  }

  loadAgents(target, cx) {
    const request = { target, agents: null, failed: false };
    this.agentRequest = request;
    cx.spawn(async (cx) => {
      try {
        request.agents = (await knownAgents({ on: target || null })).filter((agent) => agent.installed);
      } catch {
        request.agents = [];
        request.failed = true;
      }
      if (this.agentRequest === request) cx.notify();
    });
  }

  // This mod's own icons.
  m(name) {
    return `mods/gx7-home/${name}.svg`;
  }

  // The day, and what is going on.
  greeting(t, list) {
    const now = new Date();
    const hour = now.getHours();
    const hello = hour < 5 ? "Good night" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
    const two = (n) => String(n).padStart(2, "0");
    const day = `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][now.getDay()]} ${now.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][now.getMonth()]}`;
    const count = (status) => list.filter((session) => session.status === status).length;
    const part = (status, text) => count(status) ? [h_flex().gap(6).items_center()
      .child(div().size(6).rounded_full().bg(tone(t, status))).child(div().child(`${count(status)} ${text}`))] : [];
    return v_flex().items_center().gap(12)
      .child(image("mods/gx7-home/logo-2.svg").w(136).h(56))
      .child(div().mt(6).text_size(32).text_color("#f2f2f2").child(`${hello}, ${person()}`))
      .child(h_flex().gap(14).items_center().font_family("Geist Mono").text_size(11.5).text_color(t.muted)
        .children([div().text_color(t.foreground).child(`${two(now.getHours())}:${two(now.getMinutes())}`), div().child(day),
          ...part("blocked", "need you"), ...part("done", "finished"), ...part("working", "working")]));
  }

  // The projects, last active first, with what their agents did last.
  cards(t, list) {
    const latest = (own) => Math.max(0, ...own.map((session) => session.since ?? 0));
    const all = (shared("gx7.projects") ?? []).map((project) => ({ project, own: list.filter((session) => session.project.id === project.id)
      .sort((a, b) => (b.since ?? 0) - (a.since ?? 0)) })).sort((a, b) => latest(b.own) - latest(a.own)).slice(0, 6);
    if (!all.length) return null;
    const per = Math.min(3, all.length), width = per === 1 ? 420 : Math.floor((680 - 12 * (per - 1)) / per);
    return h_flex().mt(26).w_full().max_w(680).flex_wrap().gap(12).justify_center()
      .children(all.map(({ project, own }) => v_flex().id(`card-${project.id}`).w(width).flex_none().p(12).gap(9).rounded(10)
        .bg(t.background.slice(0, 7)).border_1().border_color(`${project.color}55`)
        .cursor_pointer().hover((s) => s.border_color(project.color)).tooltip(`Go to ${project.name}`)
        .on_click(() => {
          if (project.spaces[0]) run("space.select", { id: project.spaces[0] });
          run("layout.select", { stack: "main-stack", child: "work" });
        })
        .child(h_flex().gap(10).items_center()
          .child(projectMark(project, 28, "mods/gx7-home/house.svg"))
          .child(div().flex_1().min_w(0).truncate().text_size(13.5).font_medium().text_color(t.foreground).child(project.name))
          .child(div().flex_none().font_family("Geist Mono").text_size(10.5).text_color(t.dim).child(ago(latest(own)))))
        .children(own.length ? own.slice(0, 2).map((session) => h_flex().id(`cs-${session.address}`).gap(8).items_center().px(4).mx(-4).py(3).rounded(6)
          .hover((s) => s.bg(t.hover)).on_click((_e, cx) => { cx.stop_propagation(); goTo(session); })
          .child(div().size(6).flex_none().rounded_full().bg(session.color))
          .child(v_flex().flex_1().min_w(0)
            .child(div().w_full().truncate().text_size(12).text_color(t.muted).child(session.name))
            .child(div().w_full().truncate().text_size(11).text_color(tone(t, session.status)).child(session.doing))))
          : [div().text_size(11.5).text_color(t.dim).child("No agent running")])
        .when(own.length > 2, (el) => el.child(div().text_size(11).text_color(t.dim).child(`+${own.length - 2} more`)))));
  }

  agent() {
    const chosen = shared("gx7.agent");
    const list = this.agentRequest?.agents ?? [];
    if (chosen === "Shell") return null;
    return list.find((a) => a.name === chosen) ?? list[0] ?? null;
  }

  // The project picked for the next session, else the shown one.
  space() {
    const list = spaces();
    return list.find((s) => s.id === shared("gx7.project")) ?? list.find((s) => s.active);
  }

  // Where a session in this space starts. Another project's folder is always
  // given: Herdr's own default is the focused terminal's.
  spaceFolder(space) {
    if (!space) return null;
    if (space.active && focused()?.cwd) return focused().cwd;
    const tabs = space.tabs.map((tab) => tab.id);
    return panes().find((p) => p.cwd && tabs.includes(p.tab))?.cwd ?? (space.folder || null);
  }

  // A folder picked by hand counts only for the project it was picked in.
  picked(space) {
    return this.folder && this.folderFor === (space?.id ?? null) ? this.folder : null;
  }

  // "" is this computer, a name is another machine, null follows the space.
  target(space) {
    return shared("gx7.machine") ?? space?.machine ?? "";
  }

  machineState(target) {
    return target ? (machines().find((machine) => machine.name === target)?.layout ?? "unavailable") : "ready";
  }

  submit(cx) {
    const space = this.space();
    const target = this.target(space);
    if (this.machineState(target) !== "ready" || this.agentRequest?.target !== target || !this.agentRequest.agents
      || (this.agentRequest.failed && shared("gx7.agent") !== "Shell")) return;
    const text = (this.input.value() ?? "").trim();
    const agent = this.agent();
    const sameSpace = space && target === (space.machine ?? "");
    const name = text ? shortName(text) : agent?.name;
    const args = {};
    const picked = this.picked(space);
    if (!target && picked) args.folder = picked;
    else if (sameSpace && !space.active && this.spaceFolder(space)) args.folder = this.spaceFolder(space);
    if (agent?.run) {
      args.argv = agent.run;
      if (text) args.task = text;
    }
    if (sameSpace) {
      run("tab.new", { ...args, space: space.id, ...(name && { name }) });
    } else {
      run("space.new", { ...args, machine: target, ...(name && { tab: name }) });
    }
    run("layout.select", { stack: "main-stack", child: "work" });
    this.input.set_value("");
    this.folder = null;
    if (shared("gx7.project")) setShared("gx7.project", null);
    if (cx) cx.notify();
  }

  pick(cx) {
    cx.spawn(async (cx) => {
      let folder;
      try {
        folder = await pickFolder({ prompt: "Choose session folder" });
      } catch {
        return;
      }
      if (!folder) return;
      this.folder = folder;
      this.folderFor = this.space()?.id ?? null;
      cx.notify();
    });
  }

  composer(t, space, target, machineState) {
    const agent = this.agent();
    const request = this.agentRequest;
    const ready = machineState === "ready";
    const loading = ready && !request?.agents;
    const canChoose = ready && !loading;
    const canStart = canChoose && (!request.failed || shared("gx7.agent") === "Shell");
    const icon = agent?.icon
      ? (agent.tint ? svg(agent.icon).size(14).flex_none().text_color(t.accent) : image(agent.icon).w(14).h(14).flex_none())
      : svg(agent || loading ? this.m("autonomy") : I("terminal")).size(14).flex_none().text_color(t.accent);
    const pill = h_flex()
      .id("gx7-agent")
      .h(28)
      .px(7)
      .gap(7)
      .flex_none()
      .items_center()
      .rounded(6)
      .font_family("Geist Mono")
      .text_size(11.5)
      .text_color(t.muted)
      .when(canChoose, (el) => el.cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Choose what to start")
        .on_click(() => openOverlay({ mod: "gx7-agents", kind: "popup", width: 232, height: 300,
          props: { agents: request.agents, selected: canStart ? (agent?.name ?? "Shell") : null, failed: request.failed } })))
      .child(icon)
      .child(div().max_w(125).truncate().child(!ready ? (machineState === "loading" ? "Loading machine…" : "Machine unavailable") : loading ? "Checking agents…"
        : !canStart ? "Agent check failed" : agent?.name ?? "Shell"))
      .when(canChoose, (el) => el.child(svg(I("chevron-down")).size(11).flex_none().text_color(t.dim)));
    const folder = (!target && this.picked(space)) || ((space?.machine ?? "") === target && this.spaceFolder(space));
    const folderName = folder ? folder.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || folder : "~";
    const chip = h_flex()
      .id("gx7-folder")
      .h(26)
      .px(7)
      .gap(6)
      .min_w(0)
      .items_center()
      .rounded(6)
      .font_family("Geist Mono")
      .text_size(11.5)
      .text_color(t.muted)
      .tooltip(target ? (folder || "Machine home folder") : (folder || "Choose a local folder"))
      .when(!target, (el) => el.cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => this.pick(cx)))
      .child(svg(I("folder")).size(13).flex_none().text_color(t.dim))
      .child(div().min_w(0).max_w(180).truncate().child(folderName))
      .when(!target, (el) => el.child(svg(I("chevron-down")).size(11).flex_none().text_color(t.dim)));
    const here = space && (space.machine ?? "") === target;
    const project = h_flex()
      .id("gx7-project")
      .h(28)
      .px(7)
      .gap(7)
      .min_w(0)
      .items_center()
      .rounded(6)
      .font_family("Geist Mono")
      .text_size(11.5)
      .text_color(here && !space.active ? t.foreground : t.muted)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip("Choose the project this session starts in")
      .on_click(() => openOverlay({ mod: "gx7-projects", kind: "popup", width: 280, height: 320 }))
      .child(svg(I("layers")).size(13).flex_none().text_color(t.accent))
      .child(div().min_w(0).max_w(170).truncate().child(here ? space.name : "New project"))
      .child(svg(I("chevron-down")).size(11).flex_none().text_color(t.dim));
    const send = div()
      .id("gx7-send")
      .size(30)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded_full()
      .bg(canStart ? t.solid : t.raised)
      .when(canStart, (el) => el.cursor_pointer()
        .hover((s) => s.opacity(0.88))
        .tooltip(agent ? "Start agent session" : "Start shell session")
        .on_click((_e, cx) => this.submit(cx)))
      .child(svg(this.m("arrow-up")).size(15).text_color(canStart ? t.solid_foreground : t.dim));
    return v_flex()
      .w_full()
      .max_w(680)
      .mt(30)
      .rounded(10)
      .bg(t.background.slice(0, 7))
      .border_1()
      .border_color(t.border)
      .shadow_lg()
      .child(Textarea.new(this.input).h(74).px(16).pt(15).font_family("Geist Mono").text_size(13).text_color(t.foreground))
      .child(h_flex()
        .px(12)
        .pb(12)
        .pt(4)
        .gap(8)
        .items_center()
        .child(div()
          .id("gx7-plus")
          .size(28)
          .flex_none()
          .flex()
          .items_center()
          .justify_center()
          .rounded(6)
          .border_1()
          .border_color(t.border)
          .text_color(t.dim)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip("More actions in the current workstream")
          .on_click(() => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 }))
          .child(svg(I("plus")).size(14)))
        .child(pill)
        .child(project)
        .child(div().flex_1())
        .child(chip)
        .child(send));
  }

  render(cx) {
    const t = theme();
    const space = this.space();
    const target = this.target(space);
    const machineState = this.machineState(target);
    const list = sessions();
    const cards = this.cards(t, list);
    if (machineState === "ready" && this.agentRequest?.target !== target && !checking()) this.loadAgents(target, cx);
    if (machineState !== "ready") this.agentRequest = null;
    return v_flex()
      .size_full()
      .child(v_flex()
        .size_full()
        .flex_1()
        .items_center()
        .justify_center()
        .px(24)
        .pb(40)
      .child(this.greeting(t, list))
      .child(this.composer(t, space, target, machineState))
      .child(h_flex().mt(14).gap(8).items_center()
        .child(h_flex()
          .id("gx7-machine")
          .h(24)
          .px(8)
          .gap(6)
          .items_center()
          .rounded(6)
          .bg(t.background.slice(0, 7))
          .border_1()
          .border_color(t.border)
          .font_family("Geist Mono")
          .text_size(10.5)
          .text_color(t.foreground)
          .tooltip(target ? `Sessions start on ${target}: click to change` : "Sessions start on this computer: click to change")
          .cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => openOverlay({ mod: "gx7-machines", kind: "popup", width: 232, height: 220 }))
          .child(svg(I(target ? "server" : "monitor")).size(12).flex_none().text_color(t.dim))
          .child(div().max_w(160).truncate().child(target || "Local"))
          .child(svg(I("chevron-down")).size(10).flex_none().text_color(t.dim))))
      .when(Boolean(cards), (el) => el.child(cards)));
  }
}
