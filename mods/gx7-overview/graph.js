// The agents as a living graph: projects, their sessions, the subagents each
// one sent out. Nodes push each other apart and links pull them together, until
// they settle; light runs along the links of whatever is working.
//
// Drag a node or the background, scroll to zoom, click to go.

import { div, svg, PathBuilder, Background } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run } from "herdr";
import { ago, glyph, goTo, projectMark, tone } from "./look.js";

const SHOWN = 14; // subagents drawn per session: the running ones, then the newest
const SIZE = { project: 58, session: 46, sub: 26, more: 26 };
const LENGTH = { session: 210, sub: 135, more: 135 };
// The room a node and its label take, from its centre.
const ROOM = { project: [75, 58, 74], session: [88, 44, 66], sub: [64, 28, 48], more: [40, 26, 40] }; // half width, above, below
const WEIGHT = { project: 3.2, session: 2.2, sub: 1, more: 1 };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const alpha = (color, share) => `${color.slice(0, 7)}${Math.round(clamp(share, 0, 1) * 255).toString(16).padStart(2, "0")}`;

export class Graph {
  constructor() {
    this.nodes = new Map();
    this.links = [];
    this.heat = 0;
    this.phase = 0;
    this.view = { x: 0, y: 0, zoom: 1 };
    this.free = false; // moved by hand: stop fitting the view
    this.hovered = null;
    this.held = null;
    this.box = { width: 1000, height: 700 };
  }

  get busy() {
    return this.links.some((link) => link.live);
  }

  // Takes the agents as they are now, and keeps every node where it was.
  update(sessions, subagents) {
    const next = new Map();
    const links = [];
    const add = (id, kind, data, parent) => {
      const was = this.nodes.get(id);
      const from = parent && next.get(parent);
      let spot = was;
      if (!was) {
        // Fanned out behind its parent, away from what the parent hangs from.
        const over = from?.parent && next.get(from.parent);
        const nth = links.filter((link) => link.from === parent).length;
        const turn = over ? Math.atan2(from.y - over.y, from.x - over.x) + Math.ceil(nth / 2) * (nth % 2 ? 0.62 : -0.62) : next.size * 2.399963;
        const far = from ? LENGTH[kind] * (nth > 8 ? 1.5 : 1) : 260 * Math.sqrt(next.size);
        spot = { x: (from?.x ?? 0) + Math.cos(turn) * far, y: (from?.y ?? 0) + Math.sin(turn) * far, vx: 0, vy: 0 };
        this.heat = 1;
      }
      const node = { id, kind, parent: parent ?? null, x: spot.x, y: spot.y, vx: spot.vx, vy: spot.vy, ...data };
      next.set(id, node);
      if (from) links.push({ from: from.id, to: id, live: Boolean(data.live), color: data.color, faded: data.faded });
    };
    for (const session of sessions) {
      const project = session.project;
      if (!next.has(`p${project.id}`)) add(`p${project.id}`, "project", { project, color: project.color.slice(0, 7), label: project.name });
      const own = subagents.get(session.address) ?? [];
      const here = `s${session.address}`;
      add(here, "session", { session, color: session.color, label: session.name, live: session.status === "working" }, `p${project.id}`);
      const running = own.filter((sub) => sub.state === "running");
      const picked = [...running, ...own.filter((sub) => sub.state !== "running")].slice(0, Math.max(SHOWN, running.length));
      const ids = new Set(picked.map((sub) => sub.id));
      // Parents first, so a subagent's own subagents hang from it.
      const left = [...picked];
      const placed = new Set();
      while (left.length) {
        const at = left.findIndex((sub) => !sub.parent || !ids.has(sub.parent) || placed.has(sub.parent));
        const [sub] = left.splice(Math.max(0, at), 1);
        placed.add(sub.id);
        add(`${here}/${sub.id}`, "sub", { sub, session, color: session.color, label: sub.name, live: sub.state === "running", faded: sub.state !== "running" },
          sub.parent && placed.has(sub.parent) && next.has(`${here}/${sub.parent}`) ? `${here}/${sub.parent}` : here);
      }
      if (own.length > picked.length) add(`${here}/more`, "more", { session, count: own.length - picked.length, color: session.color, label: "earlier", faded: true }, here);
    }
    if (next.size !== this.nodes.size) this.heat = Math.max(this.heat, 0.6);
    this.nodes = next;
    this.links = links;
    if (this.held && !next.has(this.held.id) && this.held.id !== "background") this.held = null;
    if (this.hovered && !next.has(this.hovered)) this.hovered = null;
  }

  // One step of the forces.
  step() {
    const all = [...this.nodes.values()];
    const heat = this.heat;
    for (let i = 0; i < all.length; i++) {
      const a = all[i];
      for (let j = i + 1; j < all.length; j++) {
        const b = all[j];
        let dx = a.x - b.x || 0.1, dy = a.y - b.y || 0.1;
        // Labels are wide and sit below: count height a little more.
        const d2 = Math.max(400, dx * dx * 0.8 + dy * dy * 1.3);
        const push = (60000 * WEIGHT[a.kind] * WEIGHT[b.kind] * heat) / d2 / Math.sqrt(d2);
        a.vx += (dx * push) / WEIGHT[a.kind]; a.vy += (dy * push) / WEIGHT[a.kind];
        b.vx -= (dx * push) / WEIGHT[b.kind]; b.vy -= (dy * push) / WEIGHT[b.kind];
      }
      a.vx -= a.x * 0.005 * heat; a.vy -= a.y * 0.010 * heat; // a wide page
    }
    for (const link of this.links) {
      const a = this.nodes.get(link.from), b = this.nodes.get(link.to);
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
      const pull = ((d - LENGTH[b.kind]) / d) * 0.16 * heat;
      const share = WEIGHT[b.kind] / (WEIGHT[a.kind] + WEIGHT[b.kind]);
      a.vx += dx * pull * share; a.vy += dy * pull * share;
      b.vx -= dx * pull * (1 - share); b.vy -= dy * pull * (1 - share);
    }
    for (const node of all) {
      if (this.held?.id === node.id) { node.vx = node.vy = 0; continue; }
      node.vx = clamp(node.vx * 0.72, -40, 40); node.vy = clamp(node.vy * 0.72, -40, 40);
      node.x += node.vx; node.y += node.vy;
    }
    // No node over another one or its label: part them along the shorter way.
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j], [wa, ua, da] = ROOM[a.kind], [wb, ub, db] = ROOM[b.kind];
      const dx = b.x - a.x, dy = b.y - a.y;
      const ox = wa + wb - Math.abs(dx), oy = (dy > 0 ? da + ub : db + ua) - Math.abs(dy);
      if (ox <= 0 || oy <= 0) continue;
      const share = this.held?.id === a.id ? 0 : this.held?.id === b.id ? 1 : WEIGHT[b.kind] / (WEIGHT[a.kind] + WEIGHT[b.kind]);
      const side = ox < oy ? [Math.sign(dx || 1) * ox * 0.5, 0] : [0, Math.sign(dy || 1) * oy * 0.5];
      a.x -= side[0] * share; a.y -= side[1] * share;
      b.x += side[0] * (1 - share); b.y += side[1] * (1 - share);
    }
    this.heat = heat < 0.02 ? 0 : heat * (this.held && this.held.id !== "background" ? 1 : 0.975);
  }

  // Moves everything on by one frame. False when nothing moves any more.
  tick() {
    const moving = this.heat > 0;
    if (moving) this.step();
    if (!this.free) moving ? this.fit(0.18) : this.fit(1);
    if (this.busy) this.phase = (this.phase + 0.011) % 1;
    return moving || this.busy;
  }

  // Eases the view to show every node.
  fit(share) {
    const all = [...this.nodes.values()];
    if (!all.length) return;
    const xs = all.map((n) => n.x), ys = all.map((n) => n.y);
    const x0 = Math.min(...xs) - 95, x1 = Math.max(...xs) + 95, y0 = Math.min(...ys) - 55, y1 = Math.max(...ys) + 80;
    const zoom = clamp(Math.min(this.box.width / (x1 - x0), this.box.height / (y1 - y0)), 0.35, 1.35);
    const to = { zoom, x: -((x0 + x1) / 2) * zoom, y: -((y0 + y1) / 2) * zoom };
    for (const key of ["x", "y", "zoom"]) this.view[key] += (to[key] - this.view[key]) * share;
  }

  place(node) {
    const { x, y, zoom } = this.view;
    return [this.box.width / 2 + x + node.x * zoom, this.box.height / 2 + y + node.y * zoom];
  }

  // The hovered node with what it hangs from and what hangs from it.
  near() {
    if (!this.hovered) return null;
    const out = new Set([this.hovered]);
    for (let up = this.nodes.get(this.hovered)?.parent; up; up = this.nodes.get(up)?.parent) out.add(up);
    for (const link of this.links) if (out.has(link.from) && (link.from === this.hovered || this.under(link.from))) out.add(link.to);
    return out;
  }

  under(id) {
    for (let up = this.nodes.get(id)?.parent; up; up = this.nodes.get(up)?.parent) if (up === this.hovered) return true;
    return false;
  }

  // A gentle bow, always to the same side of the link.
  curve(link) {
    const [x0, y0] = this.place(this.nodes.get(link.from)), [x1, y1] = this.place(this.nodes.get(link.to));
    const bow = 0.13;
    return { x0, y0, x1, y1, cx: (x0 + x1) / 2 - (y1 - y0) * bow, cy: (y0 + y1) / 2 + (x1 - x0) * bow };
  }

  wire(t, link, near) {
    const { x0, y0, x1, y1, cx, cy } = this.curve(link);
    const lit = near ? near.has(link.from) && near.has(link.to) : true;
    const strength = (lit ? 1 : 0.18) * (link.live ? 0.95 : link.faded ? 0.38 : 0.62) * (near && lit ? 1.35 : 1);
    const from = this.nodes.get(link.from).color, to = link.color;
    // GPUI measures the angle from the top, clockwise, as CSS does.
    const angle = ((Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI + 90 + 360) % 360;
    const line = (width, share) => globalThis.window.paint_path(
      PathBuilder.stroke(width).move_to(x0, y0).curve_to(x1, y1, cx, cy).build(),
      Background.linear_gradient(angle, alpha(from, share * 0.7), alpha(to, share))).absolute().top(0).left(0).size_full();
    const out = [line(link.live ? 9 : 6, strength * 0.1), line(link.live ? 2 : 1.4, strength)];
    if (link.live) {
      for (const [lag, size, share] of [[0, 6, 1], [0.03, 4.5, 0.6], [0.06, 3, 0.35], [0.5, 6, 1], [0.53, 4.5, 0.6], [0.56, 3, 0.35]]) {
        const p = (this.phase * 2 + 1 - lag) % 1, q = 1 - p;
        const x = q * q * x0 + 2 * q * p * cx + p * p * x1, y = q * q * y0 + 2 * q * p * cy + p * p * y1;
        out.push(div().absolute().left(x - size / 2).top(y - size / 2).size(size).rounded_full()
          .bg(lag % 0.5 === 0 ? "#ffffff" : to).opacity(share * Math.sin(Math.PI * p) * (lit ? 1 : 0.2)));
      }
    }
    return out;
  }

  // A faint grid of dots behind it all, made again only when the size changes.
  grid(t) {
    const { width, height } = this.box, step = 30;
    if (this.gridFor !== `${width}x${height}`) {
      this.gridFor = `${width}x${height}`;
      const path = PathBuilder.fill();
      for (let x = (width % step) / 2; x < width; x += step) for (let y = (height % step) / 2; y < height; y += step) {
        path.add_polygon([[x, y - 1], [x + 1, y], [x, y + 1], [x - 1, y]], true);
      }
      this.gridPath = path.build();
    }
    return globalThis.window.paint_path(this.gridPath, alpha(t.foreground, 0.075)).absolute().top(0).left(0).size_full();
  }

  node(t, node, near, hooks) {
    const [x, y] = this.place(node);
    const zoom = clamp(this.view.zoom, 0.6, 1.35);
    const on = this.hovered === node.id;
    const size = Math.round(SIZE[node.kind] * zoom);
    const lit = !near || near.has(node.id);
    const status = node.session?.status;
    const signal = node.kind === "session" ? { working: t.working, blocked: t.blocked, done: t.done }[status] : node.live ? t.working : null;
    const wide = node.kind === "sub" || node.kind === "more" ? 128 : 170;
    const sub = node.kind === "sub";
    const face = node.kind === "project" ? projectMark(node.project, size, "mods/gx7-overview/house.svg")
      : node.kind === "session" ? glyph(node.session, size)
      : div().size(size).rounded_full().flex().items_center().justify_center().bg(node.live ? node.color : t.background.slice(0, 7))
        .border_1().border_color(alpha(node.color, node.live ? 1 : 0.6))
        .child(node.kind === "more" ? div().text_size(Math.max(8, Math.round(9.5 * zoom))).text_color(t.muted).child(`+${node.count}`)
          : svg(`mods/gx7-overview/${node.sub.state === "finished" ? "check" : "robot"}.svg`).size(Math.round(size * 0.56)).text_color(node.live ? "#ffffff" : node.color));
    const round = sub || node.kind === "more" ? 999 : Math.round(size * 0.28);
    // Rings of light, fainter outwards.
    const glow = (node.kind === "project" ? [44, 37, 30, 24, 18, 12, 6] : node.live || on || status === "blocked" ? [26, 21, 16, 11, 6] : [10, 6, 3]).map((r) => {
      const reach = Math.round(r * zoom);
      return div().absolute().left(-reach).top(-reach).size(size + reach * 2).rounded(round === 999 ? 999 : round + reach)
        .bg(alpha(status === "blocked" ? t.blocked : node.color, 0.032 + (on ? 0.02 : 0)))
        .when(Boolean(node.live) || status === "blocked", (el) => el.loop("opacity", { from: 0.35, to: 1, period: status === "blocked" ? 900 : 1900 }));
    });
    const words = !sub || on || this.view.zoom > 0.62;
    const second = node.kind === "session" ? node.session.doing : sub ? (node.live ? node.sub.tool ?? "running" : null) : null;
    return div().absolute().left(Math.round(x - wide / 2)).top(Math.round(y - size / 2)).w(wide).flex().flex_col().items_center()
      .opacity(lit ? (node.faded && !on ? 0.8 : 1) : 0.22)
      .child(div().id(`gn-${node.id}`).relative().size(size).flex_none().cursor_pointer()
        .on_hover((over, cx) => hooks.hover(over ? node.id : null, node.id, cx))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); hooks.grab(node.id, e, cx); })
        .children(glow)
        .child(div().absolute().left(0).top(0).child(face))
        .when(Boolean(signal) && !sub, (el) => el.child(div().absolute().right(-3).bottom(-3).size(13).rounded_full().bg(t.background.slice(0, 7)).flex().items_center().justify_center()
          .child(div().size(8).rounded_full().bg(signal).when(status === "working", (dot) => dot.loop("opacity", { from: 0.35, to: 1, period: 1300 }))))))
      .when(words, (el) => el.child(div().mt(7).max_w(wide).truncate().text_center().px(4).rounded(4).bg(alpha(t.background, 0.55)).text_size(node.kind === "project" ? 13 : sub ? 10.5 : 12)
          .text_color(on || node.live || node.kind === "project" ? t.foreground : t.muted).when(node.kind === "project", (label) => label.font_medium()).child(node.label))
        .when(Boolean(second), (box) => box.child(div().max_w(wide).truncate().text_center().text_size(10).text_color(node.kind === "session" ? tone(t, status) : t.working).child(second))));
  }

  // What there is to know about the hovered node.
  card(t) {
    const node = this.nodes.get(this.hovered);
    if (!node || node.kind === "more") return null;
    const line = (name, value) => value ? [h_flex().gap(10).text_size(11)
      .child(div().w(54).flex_none().text_color(t.dim).child(name)).child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(value))] : [];
    const { sub, session, project } = node;
    const kids = this.links.filter((link) => link.from === node.id).length;
    const time = (from, to) => { const s = Math.max(0, Math.round((to - from) / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`; };
    const rows = sub ? [...line("State", sub.state === "running" ? `running for ${time(sub.since, Date.now())}` : `${sub.state} · ${ago(sub.at)}`), ...line("Took", sub.state === "running" ? null : time(sub.since, sub.at)),
        ...line("Doing", sub.tool), ...line("Type", sub.type), ...line("Model", sub.model), ...line("From", session.name)]
      : session ? [...line("State", session.doing), ...line("Since", ago(session.since)), ...line("Agent", session.program?.name), ...line("Project", session.project.name), ...line("Sent out", kids ? `${kids} subagent${kids > 1 ? "s" : ""}` : null)]
      : [...line("Sessions", String(kids))];
    return v_flex().absolute().left(20).bottom(20).w(300).p(13).gap(5).rounded(10).bg(alpha(t.background, 0.94)).border_1().border_color(alpha(node.color, 0.55)).shadow_lg()
      .child(div().pb(3).text_size(13).font_medium().text_color(t.foreground).child(sub?.name ?? session?.name ?? project.name))
      .children(rows);
  }

  act(id) {
    const node = this.nodes.get(id);
    if (node?.session) goTo(node.session);
    else if (node) {
      run("space.select", { id: node.project.spaces[0] });
      run("layout.select", { stack: "main-stack", child: "work" });
    }
  }

  render(t, wake) {
    const near = this.near();
    const hooks = {
      hover: (id, from, cx) => {
        if (this.held || (id === null && this.hovered !== from) || this.hovered === id) return;
        this.hovered = id;
        cx.notify();
      },
      grab: (id, e, cx) => { this.held = { id, x: e.position.x, y: e.position.y, moved: false }; cx.notify(); },
    };
    const drop = (cx) => {
      const held = this.held;
      this.held = null;
      if (held && !held.moved && held.id !== "background") this.act(held.id);
      cx.notify();
    };
    const card = this.card(t);
    return div().id("graph").relative().size_full().overflow_hidden()
      .on_size_change((size, cx) => {
        if (this.box.width === size.width && this.box.height === size.height) return;
        this.box = { width: size.width, height: size.height };
        if (!this.free) this.fit(1);
        cx.notify();
      })
      .on_mouse_down("left", (e, cx) => {
        if (e.click_count === 2) { this.free = false; this.fit(1); cx.notify(); return; }
        hooks.grab("background", e, cx);
      })
      .on_mouse_move((e, cx) => {
        const held = this.held;
        if (!held) return;
        if (e.pressed_button !== "left") { this.held = null; return; }
        const dx = e.position.x - held.x, dy = e.position.y - held.y;
        if (!held.moved && Math.hypot(dx, dy) < 4) return;
        held.moved = true;
        held.x = e.position.x; held.y = e.position.y;
        this.free = true;
        const node = this.nodes.get(held.id);
        if (node) {
          node.x += dx / this.view.zoom; node.y += dy / this.view.zoom;
          this.heat = Math.max(this.heat, 0.35);
          wake(cx);
        } else {
          this.view.x += dx; this.view.y += dy;
        }
        cx.notify();
      })
      .on_mouse_up("left", (_e, cx) => drop(cx))
      .on_scroll_wheel((e, cx) => {
        const zoom = clamp(this.view.zoom * Math.exp(e.delta.y * 0.0022), 0.3, 2.2), by = zoom / this.view.zoom;
        const px = (e.local_position?.x ?? this.box.width / 2) - this.box.width / 2, py = (e.local_position?.y ?? this.box.height / 2) - this.box.height / 2;
        this.view = { zoom, x: px - (px - this.view.x) * by, y: py - (py - this.view.y) * by };
        this.free = true;
        cx.notify();
      })
      .child(this.grid(t))
      .children(this.links.flatMap((link) => this.wire(t, link, near)))
      .children([...this.nodes.values()].map((node) => this.node(t, node, near, hooks)))
      .when(Boolean(card), (el) => el.child(card))
      .when(this.free, (el) => el.child(h_flex().id("graph-fit").absolute().right(20).bottom(20).h(26).px(10).items_center().rounded(7).bg(t.background.slice(0, 7))
        .border_1().border_color(t.border).text_size(11.5).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Show everything (double-click the background)")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { this.free = false; this.fit(1); cx.notify(); }).child("Fit")));
  }
}
