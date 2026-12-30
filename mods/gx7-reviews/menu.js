// One filter's choices, dropped down from its button. Several can be ticked.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { setShared, shared, theme } from "herdr";

export const FILTERS = { waiting: "gx7.reviews.filters", mine: "gx7.reviews.filters.mine" }; // facet -> chosen values
export const menuHeight = (options) => Math.min(360, options.length * 32 + 12 + 39);

export function menu({ tab, facet, options }) {
  const t = theme();
  const on = shared(FILTERS[tab]) ?? {};
  const chosen = on[facet] ?? [];
  const set = (values) => setShared(FILTERS[tab], { ...on, [facet]: values });
  const row = (id, text, count, ticked, act) => h_flex().id(id).h(32).flex_none().px(9).gap(9).items_center().rounded(7).cursor_pointer()
    .text_size(12.5).text_color(ticked ? t.foreground : t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(act)
    .child(div().size(13).flex_none().when(ticked, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(13).text_color(t.accent))))
    .child(div().flex_1().min_w(0).truncate().child(text))
    .when(count !== null, (el) => el.child(div().flex_none().font_family("Geist Mono").text_size(10.5).text_color(t.dim).child(String(count))));
  return v_flex().id("reviews-menu").size_full().p(6).bg(t.popover).overflow_y_scrollbar()
    .child(row("any", "Any", null, !chosen.length, () => set([])))
    .child(div().h(1).mx(4).my(3).flex_none().bg(t.border))
    .children(options.map(([value, count]) => row(`v-${value}`, value, count, chosen.includes(value),
      () => set(chosen.includes(value) ? chosen.filter((v) => v !== value) : [...chosen, value]))));
}
