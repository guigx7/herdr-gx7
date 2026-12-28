// A pane's header, for layouts that frame their panes:
//   { "tab": "active", "pane": { "header": { "content": { "mod": "gx7-pane" } } } }
// Shows the program's icon (the app's program table), the agent's name or
// the terminal's title, the folder, and the agent's status; buttons split, zoom and close
// this pane. Props from the app: { pane, terminal }. Click: focus the pane.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, layout, shared } from "herdr";

// The session's colour, as the sidebar keeps it, over the pane's near-black.
function blend(color, strength, light = 0) {
  return "#" + [1, 3, 5].map((i) => { const under = parseInt(theme().background.slice(i, i + 2), 16), base = under + (parseInt(color.slice(i, i + 2), 16) - under) * strength; return Math.round(base + (255 - base) * light).toString(16).padStart(2, "0"); }).join("");
}

// Match the first visible tab frame, including the active child of a stack.
function paneFrame(node) {
  if (!node || node.hidden) return null;
  if (node.content?.tab && node.content.pane) return node.content.pane;
  let children = node.children ?? [];
  if (node.type === "stack") {
    const visible = children.filter(child => !child.hidden);
    children = [visible.find(child => child.id === node.active) ?? visible[0]];
  }
  for (const child of children) {
    const frame = paneFrame(child);
    if (frame) return frame;
  }
  return null;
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

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

export default class Pane extends View {
  init() { this.hovered = false; }

  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(`mods/gx7-pane/${icon}.svg`).size(14));
  }

  render(cx) {
    const t = theme();
    const p = this.me();
    if (!p) return div();
    const name = p.name || (p.mod === "gx7-viewer" && "Files") || ((p.program?.agent || p.program?.shell) && p.program.name) || p.title || p.program?.name || "shell";
    const color = shared("gx7.palette")?.[p.tab];
    const pic = p.program && color
      ? div().size(20).flex_none().flex().items_center().justify_center().rounded(5).bg(color).child(glyphOn(p.program, color, p.program.key === "claude" ? 15 : 13))
      : icon(p.program, 14, t.dim);
    const st = p.status;
    const pane = p.pane;
    const bottom = paneFrame(layout())?.header?.position === "bottom";
    return h_flex()
      .id(`pane-head-${pane}`)
      .relative()
      .size_full()
      .px(10)
      .gap(8)
      .items_center()
      .bg(st === "blocked" ? blend(t.blocked, 0.24) : color ? blend(color, p.focused ? 0.2 : 0.1) : t.background)
      .when(bottom, el => el.border_t(1))
      .when(!bottom, el => el.border_b(1))
      .border_color(color ? blend(color, 0.35) : t.border)
      .text_size(12)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      // The edge under the header breathes while the agent works, and beats
      // while it waits for an answer.
      .when(st === "working" || st === "blocked", (el) => el.child(div().absolute().left(0).right(0).h(2)
        .when(bottom, (line) => line.top(-1)).when(!bottom, (line) => line.bottom(-1))
        .bg(st === "blocked" ? t.blocked : color ?? t.working)
        .loop("opacity", st === "blocked" ? { from: 0.25, to: 1, period: 900 } : { from: 0.12, to: 0.9, period: 2400 })))
      .when(Boolean(pic), (el) => el.child(pic))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(t.foreground).child(name))
      .child(div().flex_1().truncate().text_color(t.dim).child(folder(p.cwd)))
      .when(st === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(this.hovered, el => el
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })));
  }
}
