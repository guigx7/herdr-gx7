// Files opened beside a session: a mod pane in the session's own tab, with a
// tab per file. Files (gx7-files) puts them in shared "gx7.viewer", by session
// tab: { root, on, list: [path], at }.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState } from "gpui-base";
import { checking, panes, props, readTextFile, run, settings, setShared, shared, theme } from "herdr";
import { fileIcon } from "./icons.js";

const KEY = "gx7.viewer";
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };
const under = (root, path) => `${root.endsWith("/") ? root : `${root}/`}${path}`;

export default class GX7Viewer extends View {
  init(_props, cx) {
    this.shown = null;
    if (checking()) return;
    // The agent beside it edits these files: look again every few seconds.
    cx.timer.every(3000, (cx) => { if (this.shown) this.load(this.shown, cx); });
  }

  set() {
    return shared(KEY)?.[props()?.tab] ?? { list: [], at: 0 };
  }

  load(file, cx) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      let text = null, error = null;
      try {
        text = await readTextFile(under(file.root, file.path), { on: file.on });
        if (text === null) error = "This file is no longer available";
        else if (text.includes("\0")) { text = null; error = "Binary file · no text preview"; }
      } catch { error = "Cannot show this file (binary, too large, or unreadable)"; }
      this.loading = false;
      if (this.shown !== file || (text === this.text && error === this.error)) return;
      this.text = text;
      this.error = error;
      this.code?.release();
      this.code = null;
      if (text !== null) {
        const t = theme(), ext = file.path.includes(".") ? file.path.split(".").pop() : "txt";
        this.code = EditorState.new({ language: LANG[ext] ?? ext, readonly: true,
          value: text.length > 400000 ? `${text.slice(0, 400000)}\n… (file truncated)` : text,
          syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
      }
      cx.notify();
    });
  }

  change(edit) {
    const all = { ...(shared(KEY) ?? {}) };
    const set = { ...this.set(), list: [...this.set().list] };
    edit(set);
    set.at = Math.max(0, Math.min(set.at, set.list.length - 1));
    if (set.list.length) all[props().tab] = set; else delete all[props().tab];
    setShared(KEY, all);
    if (!set.list.length) {
      const own = panes().find((p) => p.mod === "gx7-viewer" && p.tab === props().tab);
      if (own) run("pane.close", { pane: own.pane });
    }
  }

  render(cx) {
    const t = theme();
    const set = this.set();
    const path = set.list[set.at];
    const id = path ? JSON.stringify([set.on, set.root, path]) : null;
    if (id !== this.id) {
      this.id = id;
      this.code?.release();
      this.code = null;
      this.text = undefined;
      this.error = null;
      this.loading = false;
      this.shown = path ? { root: set.root, on: set.on ?? null, path } : null;
      if (this.shown && !checking()) this.load(this.shown, cx);
    }
    const font = settings();
    return v_flex().size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .child(h_flex().id("viewer-tabs").h(32).flex_none().px(8).gap(4).items_center().overflow_x_scrollbar().border_b(1).border_color(t.border)
        .children(set.list.map((file, i) => h_flex().id(`vt-${file}`).h(24).flex_none().pl(8).pr(4).gap(6).items_center().rounded(6).text_size(12)
          .text_color(i === set.at ? t.foreground : t.muted).when(i === set.at, (el) => el.bg(t.selected))
          .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(file)
          .on_click(() => this.change((s) => { s.at = i; }))
          .child(image(fileIcon(file)).w(14).h(14).flex_none())
          .child(div().max_w(180).truncate().child(file.split("/").pop()))
          .child(div().id(`vx-${file}`).size(16).flex_none().flex().items_center().justify_center().rounded(4).text_color(t.dim)
            .hover((s) => s.bg(t.raised).text_color(t.foreground)).tooltip("Close")
            .on_click((_e, cx) => { cx.stop_propagation(); this.change((s) => { s.list.splice(i, 1); if (i < s.at) s.at -= 1; }); })
            .child(svg("mods/workspace-chrome/x.svg").size(10))))))
      .child(this.code
        ? Editor.new(this.code).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0)
        : div().p(14).text_size(12.5).text_color(t.dim).child(this.error || (path ? "Loading file…" : "No file open")));
  }
}
