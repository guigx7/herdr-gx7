// Open a project: type to find a folder already worked in, or pick one in the
// Finder. Up and down move, Enter opens, Esc leaves. A folder that is open
// already is gone to, not opened twice.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { checking, closeOverlay, home, machines, panes, pickFolder, props, run, setShared, shared, spaces, theme } from "herdr";
import { recentFolders, OPENED, HIDDEN } from "./folders.js";

const I = (name) => `mods/workspace-chrome/${name}.svg`;
const plain = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const nameOf = (path) => path.replace(/\/+$/, "").split("/").pop() || path;

export default class GX7Open extends View {
  init(_props, cx) {
    this.folders = null;
    this.at = 0;
    this.input = InputState.new({ placeholder: "Search projects…" });
    this.input.on("change", (_e, cx) => { this.at = 0; cx.notify(); });
    this.input.on("submit", (_e, cx) => { const row = this.found()[this.at]; if (row) this.open(row.path); else cx.notify(); });
    if (checking()) return;
    this.input.focus();
    cx.spawn(async (cx) => { this.folders = await recentFolders().catch(() => []); cx.notify(); });
  }

  // Every word typed must be in the path; a match in the name comes first.
  found() {
    const words = plain(this.input.value() ?? "").split(/\s+/).filter(Boolean);
    const list = (this.folders ?? []).filter(({ path }) => words.every((word) => plain(path).includes(word)));
    if (!words.length) return list;
    const rank = ({ path }) => { const name = plain(nameOf(path)); return name.startsWith(words[0]) ? 0 : words.every((word) => name.includes(word)) ? 1 : 2; };
    return list.map((row) => [rank(row), row]).sort((a, b) => a[0] - b[0]).map(([, row]) => row);
  }

  // The space a folder is open in, by the project's root or a terminal's folder.
  spaceOf(path) {
    const project = (shared("gx7.projects") ?? []).find((p) => !p.machine && p.top === path);
    if (project?.spaces[0]) return project.spaces[0];
    const tab = panes().find((pane) => pane.cwd === path)?.tab;
    return spaces().find((space) => !space.machine && space.tabs.some((item) => item.id === tab))?.id ?? null;
  }

  open(path) {
    closeOverlay(props()?.overlay);
    setShared(OPENED, Object.fromEntries([[path, Date.now()], ...Object.entries(shared(OPENED) ?? {}).filter(([old]) => old !== path)].slice(0, 60)));
    if ((shared(HIDDEN) ?? []).includes(path)) setShared(HIDDEN, shared(HIDDEN).filter((old) => old !== path));
    const space = this.spaceOf(path);
    if (space) run("space.select", { id: space }); else run("space.new", { folder: path, machine: "" });
    run("layout.select", { stack: "main-stack", child: "work" });
  }

  pick(cx) {
    cx.spawn(async () => {
      const folder = await pickFolder({ prompt: "Open" }).catch(() => null);
      if (folder) this.open(folder);
    });
  }

  key(e, cx) {
    const step = { down: 1, up: -1, "ctrl-n": 1, "ctrl-p": -1 }[e.keystroke];
    if (e.keystroke === "cmd-o") { cx.stop_propagation(); this.pick(cx); return; }
    if (!step) return;
    cx.stop_propagation();
    const many = this.found().length;
    if (many) this.at = (this.at + step + many) % many;
    cx.notify();
  }

  render() {
    const t = theme();
    const list = this.found();
    // The highlighted row stays in sight without the list having to scroll to it.
    const first = Math.max(0, this.at - 8);
    const action = (id, icon, text, key, act) => h_flex().id(id).h(32).flex_none().px(10).gap(9).items_center().rounded(7).text_size(12.5).text_color(t.muted)
      .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(act)
      .child(svg(I(icon)).size(14).flex_none().text_color(t.accent)).child(div().flex_1().min_w(0).truncate().child(text))
      .when(Boolean(key), (el) => el.child(div().font_family("Geist Mono").text_size(10.5).text_color(t.dim).child(key)));
    const others = machines().filter((machine) => machine.name && machine.layout === "ready");
    return v_flex().id("gx7-open").size_full().bg(t.popover).on_key_down((e, cx) => this.key(e, cx))
      .child(h_flex().h(42).flex_none().px(14).gap(9).items_center().border_b(1).border_color(t.border)
        .child(svg(I("search")).size(13).flex_none().text_color(t.dim))
        .child(Input.new(this.input).flex_1().h_full().text_size(13).text_color(t.foreground)))
      .child(v_flex().id("open-list").flex_1().min_h(0).p(6).overflow_y_scrollbar()
        .when(!list.length, (el) => el.child(div().p(10).text_size(12).text_color(t.dim).child(this.folders === null ? "Looking for your projects…" : "No project by that name")))
        .children(list.slice(first).map(({ path }, i) => {
          const on = first + i === this.at, open = this.spaceOf(path) !== null;
          const parent = path.slice(0, path.length - nameOf(path).length - 1).replace(home(), "~");
          return h_flex().id(`open-${path}`).h(42).flex_none().px(10).gap(8).items_center().rounded(7).cursor_pointer().when(on, (el) => el.bg(t.selected))
            .hover((s) => s.bg(t.hover)).tooltip(open ? `${path}: already open, go to it` : path).on_click(() => this.open(path))
            .child(v_flex().flex_1().min_w(0)
              .child(div().w_full().truncate().text_size(13).text_color(on ? t.foreground : t.muted).child(nameOf(path)))
              .child(div().w_full().truncate().text_size(10.5).text_color(t.dim).child(parent)))
            .when(open, (el) => el.child(div().size(6).flex_none().rounded_full().bg(t.done)))
            .child(div().id(`hide-${path}`).size(20).flex_none().flex().items_center().justify_center().rounded(5).text_color(t.dim).opacity(on ? 0.9 : 0.35)
              .hover((s) => s.bg(t.raised).text_color(t.foreground).opacity(1)).tooltip("Take off this list (the folder stays)")
              .on_click((_e, cx) => {
                cx.stop_propagation();
                setShared(HIDDEN, [...(shared(HIDDEN) ?? []), path]);
                this.folders = this.folders.filter((row) => row.path !== path);
                this.at = Math.min(this.at, Math.max(0, this.found().length - 1));
                cx.notify();
              }).child(svg(I("x")).size(10)));
        })))
      .child(v_flex().flex_none().p(6).border_t(1).border_color(t.border)
        .child(action("open-finder", "folder-plus", "Choose a folder in Finder…", "⌘O", (_e, cx) => this.pick(cx)))
        .children(others.map((machine) => action(`open-on-${machine.name}`, "server", `New project on ${machine.name}`, null, () => {
          closeOverlay(props()?.overlay);
          run("space.new", { machine: machine.name });
          run("layout.select", { stack: "main-stack", child: "work" });
        }))));
  }
}
