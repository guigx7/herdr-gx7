// Every script of the project's package.json, to run in its terminal panel.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, run, closeOverlay, shared, theme } from "herdr";

export default class GX7Scripts extends View {
  render() {
    const t = theme();
    const { list = [], tool = "npm", running = [] } = shared("gx7.scripts") ?? {};
    return v_flex().size_full().p(6)
      .child(div().flex_none().px(8).pt(4).pb(6).text_size(10.5).text_color(t.dim).child(`${tool} run`.toUpperCase()))
      .child(v_flex().id("scripts-list").flex_1().min_h(0).overflow_y_scrollbar()
        .children(list.map(({ name, text }) => h_flex().id(`script-${name}`).h(38).flex_none().px(8).gap(9).items_center().rounded(7)
          .cursor_pointer().hover((s) => s.bg(t.hover)).tooltip(text)
          .on_click(() => { closeOverlay(props().overlay); run(`gx7-status.term-run:${name}`); })
          .child(svg(running.includes(name) ? "mods/workspace-chrome/square.svg" : "mods/gx7-status/play.svg").size(12).flex_none()
            .text_color(running.includes(name) ? t.done : t.accent))
          .child(v_flex().flex_1().min_w(0)
            .child(div().w_full().truncate().text_size(12.5).text_color(t.foreground).child(name))
            .child(div().w_full().truncate().text_size(10.5).font_family("Geist Mono").text_color(t.dim).child(text))))));
  }
}
