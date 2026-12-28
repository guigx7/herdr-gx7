// A project's own look: nickname, colour and icon. Opened by a right-click on
// the project, with props { key, id, name, top, machine, color, space }. The
// choices live in shared "gx7.custom", by repo (or by space outside one):
// { name?, color?, icon?: { emoji } | { image }, sound?: 1 to 6, or 0 for none }.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { appHome, checking, closeOverlay, exec, openOverlay, pickFiles, playSound, props, setShared, shared, theme } from "herdr";

const KEY = "gx7.custom";
const COLORS = ["#f04747", "#fb923c", "#fde047", "#a3e635", "#34d399", "#2dd4bf", "#7dd3fc", "#6a9bcc", "#818cf8", "#a78bfa", "#e879f9", "#fda4af"];
const EMOJI = ["🚀", "🔥", "⚡️", "🩸", "🦇", "👾", "🎮", "🛒", "💬", "📱", "🌐", "🧠", "📊", "💰", "🏋️", "🎨", "🔒", "🧪"];
const MOST_LOGOS = 6;

export default class GX7Project extends View {
  init(_props, cx) {
    const mine = this.mine();
    this.logos = null;
    this.input = InputState.new({ placeholder: props()?.name ?? "Name" });
    this.input.set_value(mine.name ?? "");
    this.input.on("change", () => this.set({ name: this.input.value().trim() || undefined }));
    this.input.on("submit", () => closeOverlay(props().overlay));
    if (checking()) return;
    this.input.focus();
    cx.spawn(async (cx) => { this.logos = await this.findLogos().catch(() => []); cx.notify(); });
  }

  mine() {
    return shared(KEY)?.[props()?.key] ?? {};
  }

  set(part) {
    const next = { ...this.mine(), ...part };
    for (const name of Object.keys(next)) if (next[name] === undefined) delete next[name];
    const all = { ...(shared(KEY) ?? {}) };
    if (Object.keys(next).length) all[props().key] = next; else delete all[props().key];
    setShared(KEY, all);
  }

  // Square-looking logos among the repo's files, shrunk where Herdr can draw them.
  async findLogos() {
    const { top, machine } = props();
    if (!top || machine) return [];
    const files = await exec("git", ["ls-files", "-z"], { cwd: top });
    if (files.code !== 0) return [];
    const found = files.stdout.split("\0").filter((path) => /(^|\/)(favicon|apple-(touch-)?icon|icon|logo)[^/]*\.(png|svg)$/i.test(path)
      && !/(^|\/)(node_modules|dist|build)\//.test(path)).sort((a, b) => a.length - b.length).slice(0, 14);
    const made = await Promise.all(found.map((path) => this.shrink(`${top}/${path}`)));
    return [...new Set(made.filter(Boolean))].slice(0, MOST_LOGOS);
  }

  // A 96 px PNG in Herdr's data folder, named by content so equal logos meet.
  async shrink(file) {
    const folder = `${appHome()}/data/gx7-logos`;
    const r = await exec("sh", ["-c", `mkdir -p "$2" && n=$(shasum "$1" | cut -c1-16) && out="$2/$n.png" && { [ -f "$out" ] || sips -s format png -Z 96 "$1" --out "$out" >/dev/null 2>&1; }
      set -- $(sips -g pixelWidth -g pixelHeight "$out" 2>/dev/null | awk '/pixel/{print $2}'); [ -n "$2" ] && [ $(($1 * 10)) -le $(($2 * 14)) ] && [ $(($2 * 10)) -le $(($1 * 14)) ] && printf %s "$n"`, "gx7-logo", file, folder], { timeout: 10000 });
    return r.code === 0 && r.stdout ? `data/gx7-logos/${r.stdout}.png` : null;
  }

  pick(cx) {
    cx.spawn(async () => {
      const files = await pickFiles({ prompt: "Use as icon" }).catch(() => null);
      const made = files?.[0] && await this.shrink(files[0]);
      if (made) this.set({ icon: { image: made } });
    });
  }

  render() {
    const t = theme();
    const p = props() ?? {};
    const mine = this.mine();
    const label = (text) => div().pt(10).pb(6).text_size(10.5).text_color(t.dim).child(text);
    const tile = (id, on, action) => div().id(id).size(32).flex_none().flex().items_center().justify_center().rounded(8).overflow_hidden()
      .border_1().border_color(on ? t.accent : t.border).bg(on ? t.selected : t.surface).cursor_pointer().hover((s) => s.bg(t.hover)).on_click(action);
    const grid = (children) => h_flex().flex_wrap().gap(6).children(children);
    const link = (id, icon, text, action) => h_flex().id(id).h(30).flex_none().px(6).gap(8).items_center().rounded(6).text_size(12.5).text_color(t.muted)
      .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(action).child(svg(icon).size(13)).child(div().child(text));
    return v_flex().id("project-look").size_full().p(12).overflow_y_scrollbar()
      .child(div().pb(6).text_size(10.5).text_color(t.dim).child("NICKNAME"))
      .child(h_flex().h(32).flex_none().px(9).items_center().rounded(8).bg(t.surface).border_1().border_color(t.input)
        .child(Input.new(this.input).flex_1().h_full().text_size(13).text_color(t.foreground)))
      .child(label("COLOR"))
      .child(grid([...COLORS.map((color) => div().id(`c-${color}`).size(26).flex_none().rounded_full().bg(color).cursor_pointer()
        .border_2().border_color(mine.color === color ? t.foreground : "#00000000").hover((s) => s.opacity(0.8)).on_click(() => this.set({ color }))),
        div().id("c-auto").h(26).px(9).flex().items_center().rounded_full().border_1().border_color(mine.color ? t.border : t.accent)
          .text_size(11).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover)).on_click(() => this.set({ color: undefined })).child("Auto")]))
      .child(label("ICON"))
      .child(grid([
        tile("i-auto", !mine.icon, () => this.set({ icon: undefined })).text_size(10).text_color(t.muted).child("Auto"),
        ...(this.logos ?? []).map((path) => tile(`i-${path}`, mine.icon?.image === path, () => this.set({ icon: { image: path } })).bg("#f4f4f5").child(image(path).w(24).h(24))),
        ...EMOJI.map((emoji) => tile(`i-${emoji}`, mine.icon?.emoji === emoji, () => this.set({ icon: { emoji } })).text_size(17).child(emoji)),
      ]))
      .child(label("SOUND"))
      .child(grid([[undefined, "Auto"], [1, "1"], [2, "2"], [3, "3"], [4, "4"], [5, "5"], [6, "6"], [0, "Off"]].map(([sound, text]) => div().id(`s-${text}`)
        .h(26).min_w(26).px(text.length > 1 ? 8 : 0).flex().items_center().justify_center().rounded(7).border_1().border_color(mine.sound === sound ? t.accent : t.border)
        .bg(mine.sound === sound ? t.selected : t.surface).text_size(11).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click(() => { this.set({ sound }); if (sound) playSound(`mods/gx7-status/sounds/done-${sound}.mp3`); }).child(text))))
      .child(div().h(8).flex_none())
      .child(link("i-file", "mods/workspace-chrome/folder.svg", "Choose an image…", (_e, cx) => this.pick(cx)))
      .when(Boolean(p.space), (el) => el.child(link("p-more", "mods/workspace-chrome/layers.svg", "Worktrees, rename and close…", () => {
        closeOverlay(p.overlay);
        openOverlay({ mod: "menu", kind: "popup", width: 220, height: 300, props: { tab: "space", target: { id: p.space } } });
      })));
  }
}
