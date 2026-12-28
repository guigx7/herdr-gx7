// The project a new session starts in, opened from the home screen's project
// pill. The choice is shared with the composer, which clears it once used.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, theme, shared, setShared, closeOverlay, props } from "herdr";

const I = (name) => `mods/workspace-chrome/${name}.svg`;

export default class GX7Projects extends View {
  choose(id) {
    setShared("gx7.project", id);
    // The project decides the machine.
    setShared("gx7.machine", null);
    closeOverlay(props()?.overlay);
  }

  row(t, id, icon, label, note, value, current) {
    return h_flex()
      .id(id)
      .h(30)
      .px(8)
      .gap(8)
      .flex_none()
      .items_center()
      .rounded(6)
      .text_size(12.5)
      .text_color(current ? t.foreground : t.muted)
      .when(current, (el) => el.bg(t.selected))
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click(() => this.choose(value))
      .child(svg(I(icon)).size(13).flex_none().text_color(t.dim))
      .child(div().flex_1().min_w(0).truncate().child(label))
      .when(Boolean(note), (el) => el.child(div().flex_none().max_w(120).truncate().font_family("Geist Mono").text_size(10).text_color(t.dim).child(note)))
      .when(current, (el) => el.child(svg(I("check")).size(12).flex_none().text_color(t.accent)));
  }

  render() {
    const t = theme();
    const list = spaces();
    const chosen = list.find((s) => s.id === shared("gx7.project"));
    const active = list.find((s) => s.active);
    return v_flex()
      .size_full()
      .p(6)
      .bg(t.popover)
      .child(div().px(8).pt(3).pb(6).text_size(10.5).font_medium().text_color(t.dim).child("START THE SESSION IN"))
      .child(this.row(t, "projects-follow", "layers", "Current project", active?.name, null, !chosen))
      .child(div().h(1).my(5).mx(4).flex_none().bg(t.border))
      .child(v_flex().id("gx7-project-list").flex_1().min_h(0).overflow_y_scrollbar().children(list.map((s) => this.row(
        t, `projects-${s.id}`, "folder", s.name,
        [s.machine, s.branch].filter(Boolean).join(" · "), s.id, chosen?.id === s.id))));
  }
}
