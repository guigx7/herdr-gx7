// The agents as a living map: an island per project, its sessions around its
// mark, and the subagents each one sent out: moons once they finish, standing
// at its side while they run. Light runs along the links of whatever works.
// arrange.js says where everything goes; here it glides there and is drawn.
//
// Drag a session, an island or the background, scroll to zoom, click to go.

import { div, svg, PathBuilder, Background } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run } from "herdr";
import { arrange, along, bow, sweep, sweeping, HUB, ICON, SUB, MOON, LABEL, SUBLABEL } from "./arrange.js";
import { ago, glyph, goTo, projectMark, tone } from "./look.js";

const SHOWN = 14; // moons per session, the newest; the rest are a number
const SIZE = { project: HUB, session: ICON, sub: SUB, moon: MOON, more: 21 };
const EDGE = 18; // between the islands and the page's edge
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const alpha = (color, share) => `${color.slice(0, 7)}${Math.round(clamp(share, 0, 1) * 255).toString(16).padStart(2, "0")}`;

export class Graph {
  constructor() {
    this.nodes = new Map();
    this.links = [];
    this.islands = [];
    this.moved = new Map(); // what was dragged -> how far from its place
    this.order = [];
    this.moving = false;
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

  // Takes the agents as they are now. A node keeps where it was and glides to
  // its new place; a new one comes out of its parent.
  update(sessions, subagents) {
    const next = new Map();
    const links = [];
    const projects = new Map();
    const add = (id, kind, data, parent) => {
      const was = this.nodes.get(id), from = this.nodes.get(parent);
      next.set(id, { id, kind, parent: parent ?? null, x: was?.x ?? from?.x ?? null, y: was?.y ?? from?.y ?? null, ...data });
      if (parent) links.push({ from: parent, to: id, live: Boolean(data.live), color: data.color, moon: kind === "moon" || kind === "more" });
    };
    // Always in the same order, whatever each is doing.
    const by = (key) => (a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);
    for (const session of [...sessions].sort(by((one) => `${one.project.id} ${one.address}`))) {
      const { project } = session, home = `p${project.id}`, here = `s${session.address}`;
      if (!projects.has(home)) {
        projects.set(home, { id: home, sessions: [] });
        add(home, "project", { project, color: project.color.slice(0, 7), label: project.name });
      }
      const own = subagents.get(session.address) ?? [];
      add(here, "session", { session, own, color: session.color, label: session.name, live: session.status === "working" }, home);
      const running = own.filter((one) => one.state === "running");
      const live = new Set(running.map((one) => one.id));
      const over = own.filter((one) => one.state !== "running");
      const name = (id) => `${here}/${id}`;
      const parentOf = (one) => (one.parent && one.parent !== one.id && live.has(one.parent) ? one.parent : null);
      for (const one of running) add(name(one.id), "sub", { sub: one, session, color: session.color, label: one.name, live: true }, parentOf(one) ? name(one.parent) : here);
      for (const one of over.slice(0, SHOWN)) add(name(one.id), "moon", { sub: one, session, color: session.color, label: one.name }, here);
      if (over.length > SHOWN) add(name("more"), "more", { session, count: over.length - SHOWN, color: session.color, label: "earlier" }, here);
      projects.get(home).sessions.push({ id: here, running: running.map((one) => ({ id: name(one.id), parent: parentOf(one) && name(one.parent) })),
        moons: [...over.slice(0, SHOWN).map((one) => name(one.id)), ...(over.length > SHOWN ? [name("more")] : [])] });
    }
    this.nodes = next;
    this.links = links;
    this.projects = [...projects.values()];
    for (const id of this.moved.keys()) if (!next.has(id)) this.moved.delete(id);
    if (this.held && !next.has(this.held.id) && this.held.id !== "background") this.held = null;
    if (this.hovered && !next.has(this.hovered)) this.hovered = null;
    this.plan();
  }

  // Works out the places again when what is there, or the page, changed.
  plan() {
    const { width, height } = this.box;
    const key = JSON.stringify([this.projects, Math.round(width / 20), Math.round(height / 20)]);
    if (key !== this.planned) {
      this.planned = key;
      this.places = arrange(this.projects ?? [], { width, height }, this.order);
      this.order = this.places.order;
    }
    for (const node of this.nodes.values()) {
      const [x, y] = this.target(node);
      node.flip = this.places.spots.get(node.id)?.flip;
      if (node.x === null) { node.x = x; node.y = y; }
      if (Math.abs(node.x - x) > 0.3 || Math.abs(node.y - y) > 0.3) this.moving = true;
    }
    this.islands = this.projects.map(({ id, sessions }) => {
      const [dx, dy] = this.away(id);
      const box = this.places.boxes.get(id).map((v, i) => v + (i % 2 ? dy : dx));
      // It stretches after a session dragged out of it.
      for (const session of sessions) {
        if (!this.moved.has(session.id)) continue;
        const [sx, sy] = this.away(session.id);
        for (const [x0, y0, x1, y1] of this.places.rects.get(session.id)) {
          box[0] = Math.min(box[0], x0 + sx - 24); box[1] = Math.min(box[1], y0 + sy - 24);
          box[2] = Math.max(box[2], x1 + sx + 24); box[3] = Math.max(box[3], y1 + sy + 24);
        }
      }
      const was = this.islands.find((one) => one.id === id);
      if (was && box.some((v, i) => Math.abs(v - was.at[i]) > 0.3)) this.moving = true;
      return { id, box, at: was?.at ?? box, count: sessions.length };
    });
  }

  // How far a node was dragged, with what it hangs from.
  away(id) {
    let x = 0, y = 0;
    for (let up = id; up; up = this.nodes.get(up)?.parent) { const by = this.moved.get(up); if (by) { x += by[0]; y += by[1]; } }
    return [x, y];
  }

  target(node) {
    const spot = this.places.spots.get(node.id) ?? { x: 0, y: 0 }, [x, y] = this.away(node.id);
    return [spot.x + x, spot.y + y];
  }

  // Moves everything on by one frame. False when nothing moves any more.
  tick() {
    if (this.moving) {
      const share = this.held?.moved ? 0.55 : 0.2;
      let left = false;
      for (const node of this.nodes.values()) {
        const [x, y] = this.target(node);
        node.x += (x - node.x) * share; node.y += (y - node.y) * share;
        if (Math.abs(node.x - x) > 0.3 || Math.abs(node.y - y) > 0.3) left = true;
        else { node.x = x; node.y = y; }
      }
      for (const one of this.islands) {
        one.at = one.at.map((v, i) => v + (one.box[i] - v) * share);
        if (one.at.some((v, i) => Math.abs(one.box[i] - v) > 0.3)) left = true;
        else one.at = one.box;
      }
      this.moving = left;
    }
    if (!this.free && this.fit(0.2)) this.moving = true;
    if (this.busy) this.phase = (this.phase + 0.011) % 1;
    return this.moving || this.busy;
  }

  // Straight to where it was going, when nobody is there to see it glide.
  jump() {
    for (const node of this.nodes.values()) [node.x, node.y] = this.target(node);
    for (const one of this.islands) one.at = one.box;
    if (!this.free) this.fit(1);
    this.moving = false;
  }

  // Eases the view to show every island. True while it is on its way.
  fit(share) {
    if (!this.islands.length) return false;
    const x0 = Math.min(...this.islands.map(({ box }) => box[0])), y0 = Math.min(...this.islands.map(({ box }) => box[1]));
    const x1 = Math.max(...this.islands.map(({ box }) => box[2])), y1 = Math.max(...this.islands.map(({ box }) => box[3]));
    const zoom = clamp(Math.min((this.box.width - EDGE * 2) / (x1 - x0), (this.box.height - EDGE * 2) / (y1 - y0)), 0.25, 1.3);
    const to = { zoom, x: -((x0 + x1) / 2) * zoom, y: -((y0 + y1) / 2) * zoom };
    const far = Math.abs(to.x - this.view.x) > 0.5 || Math.abs(to.y - this.view.y) > 0.5 || Math.abs(to.zoom - this.view.zoom) > 0.002;
    if (!far || share === 1) { this.view = to; return false; }
    for (const key of ["x", "y", "zoom"]) this.view[key] += (to[key] - this.view[key]) * share;
    return true;
  }

  // Everything back in its place and in view.
  tidy() {
    this.moved.clear();
    this.free = false;
    this.plan();
    this.moving = true;
  }

  spot(x, y) {
    return [this.box.width / 2 + this.view.x + x * this.view.zoom, this.box.height / 2 + this.view.y + y * this.view.zoom];
  }

  // The hovered node with what it hangs from and what hangs from it.
  near() {
    if (!this.hovered) return null;
    const out = new Set([this.hovered]);
    for (let up = this.nodes.get(this.hovered)?.parent; up; up = this.nodes.get(up)?.parent) out.add(up);
    for (const node of this.nodes.values()) if (this.under(node.id)) out.add(node.id);
    return out;
  }

  under(id) {
    for (let up = this.nodes.get(id)?.parent; up; up = this.nodes.get(up)?.parent) if (up === this.hovered) return true;
    return false;
  }

  // A project's ground, in its colour, with its name in the corner.
  ground(t, one, near) {
    const node = this.nodes.get(one.id), z = this.view.zoom;
    const [x0, y0] = this.spot(one.at[0], one.at[1]), [x1, y1] = this.spot(one.at[2], one.at[3]);
    const lit = !near || near.has(one.id);
    // Only a painted path takes a gradient.
    const r = 20 * z, shape = PathBuilder.fill().move_to(x0 + r, y0).line_to(x1 - r, y0).curve_to(x1, y0 + r, x1, y0).line_to(x1, y1 - r).curve_to(x1 - r, y1, x1, y1)
      .line_to(x0 + r, y1).curve_to(x0, y1 - r, x0, y1).line_to(x0, y0 + r).curve_to(x0 + r, y0, x0, y0).close().build();
    const fill = globalThis.window.paint_path(shape, Background.linear_gradient(160, alpha(node.color, lit ? 0.11 : 0.04), alpha(node.color, lit ? 0.03 : 0.01))).absolute().top(0).left(0).size_full();
    return [fill, div().absolute().left(x0).top(y0).w(x1 - x0).h(y1 - y0).rounded(Math.round(r)).opacity(lit ? 1 : 0.4)
      .border_1().border_color(alpha(node.color, 0.17))
      .child(h_flex().absolute().left(16 * z).top(11 * z).right(16 * z).h(18 * Math.max(z, 0.7)).gap(7).items_center()
        .child(div().min_w(0).truncate().text_size(clamp(13 * z, 9.5, 19)).font_medium().text_color(t.foreground).child(node.label))
        .when(z > 0.5, (el) => el.child(div().flex_none().text_size(clamp(11 * z, 9, 16)).text_color(alpha(node.color, 0.75)).child(`${one.count} session${one.count > 1 ? "s" : ""}`))))];
  }

  wire(t, link, near) {
    const a = this.nodes.get(link.from), b = this.nodes.get(link.to);
    const [x0, y0] = this.spot(a.x, a.y), [x1, y1] = this.spot(b.x, b.y);
    const lit = near ? near.has(link.from) && near.has(link.to) : true;
    const z = this.view.zoom;
    if (link.moon) {
      // A short spoke, from the icon's edge to the moon's.
      const far = Math.hypot(x1 - x0, y1 - y0) || 1, from = Math.min(1, (30 * z) / far), to = Math.max(from, 1 - (MOON * 0.5 * z) / far);
      return [globalThis.window.paint_path(PathBuilder.stroke(1).move_to(x0 + (x1 - x0) * from, y0 + (y1 - y0) * from).line_to(x0 + (x1 - x0) * to, y0 + (y1 - y0) * to).build(),
        Background.solid(alpha(link.color, lit ? (near ? 0.6 : 0.34) : 0.08))).absolute().top(0).left(0).size_full()];
    }
    const level = b.kind === "sub", path = (width) => {
      const pen = PathBuilder.stroke(width).move_to(x0, y0);
      return (level ? pen.cubic_bezier_to(x1, y1, ...sweep(x0, y0, x1, y1)) : pen.curve_to(x1, y1, ...bow(x0, y0, x1, y1))).build();
    };
    const strength = (lit ? 1 : 0.18) * (link.live ? 0.95 : 0.6) * (near && lit ? 1.35 : 1);
    // GPUI measures the angle from the top, clockwise, as CSS does.
    const angle = ((Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI + 90 + 360) % 360;
    const line = (width, share) => globalThis.window.paint_path(
      path(width),
      Background.linear_gradient(angle, alpha(a.color, share * 0.7), alpha(link.color, share))).absolute().top(0).left(0).size_full();
    const out = [line(link.live ? 8 : 5, strength * 0.1), line(link.live ? 2 : 1.4, strength)];
    if (link.live) {
      for (const [lag, size, share] of [[0, 6, 1], [0.03, 4.5, 0.6], [0.06, 3, 0.35], [0.5, 6, 1], [0.53, 4.5, 0.6], [0.56, 3, 0.35]]) {
        const p = (this.phase * 2 + 1 - lag) % 1, [x, y] = (level ? sweeping : along)(x0, y0, x1, y1, p);
        out.push(div().absolute().left(x - size / 2).top(y - size / 2).size(size).rounded_full()
          .bg(lag % 0.5 === 0 ? "#ffffff" : link.color).opacity(share * Math.sin(Math.PI * p) * (lit ? 1 : 0.2)));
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
    return globalThis.window.paint_path(this.gridPath, alpha(t.foreground, 0.06)).absolute().top(0).left(0).size_full();
  }

  // A soft light behind a node: one picture, tinted.
  halo(x, y, size, color, share, period) {
    return svg("mods/gx7-overview/halo.svg").absolute().left(x - size / 2).top(y - size / 2).size(size).text_color(color)
      .when(!period, (el) => el.opacity(share)).when(Boolean(period), (el) => el.loop("opacity", { from: share * 0.35, to: share, period }));
  }

  // Everything about a node shrinks and grows with the view, its label too:
  // that is what keeps apart on the page what is apart in the plan.
  node(t, node, near, hooks) {
    const [x, y] = this.spot(node.x, node.y);
    const z = this.view.zoom, { kind } = node;
    const on = this.hovered === node.id;
    const size = Math.max(6, SIZE[kind] * z);
    const lit = !near || near.has(node.id);
    const status = kind === "session" ? node.session.status : null;
    const signal = { working: t.working, blocked: t.blocked, done: t.done }[status];
    const button = (el) => el.id(`gn-${node.id}`).absolute().left(x - size / 2).top(y - size / 2).size(size).cursor_pointer().opacity(lit ? 1 : 0.22)
      .on_hover((over, cx) => hooks.hover(over ? node.id : null, node.id, cx))
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); hooks.grab(node.id, e, cx); });
    if (kind === "moon" || kind === "more") {
      const over = kind === "moon" && node.sub.state === "finished";
      return [button(div()).tooltip(kind === "more" ? `${node.count} earlier subagents` : node.label).rounded_full().flex().items_center().justify_center()
        .bg(on ? node.color : t.background.slice(0, 7)).border_1().border_color(alpha(node.color, on || near ? 1 : 0.6))
        .when(z > 0.45, (el) => el.child(kind === "more" ? div().text_size(clamp(8.5 * z, 7, 13)).text_color(t.muted).child(`+${node.count}`)
          : svg(`mods/gx7-overview/${over ? "check" : "robot"}.svg`).size(size * 0.58).text_color(on ? "#ffffff" : node.color)))];
    }
    const sub = kind === "sub";
    const face = kind === "project" ? projectMark(node.project, Math.round(size), "mods/gx7-overview/house.svg")
      : kind === "session" ? glyph(node.session, Math.round(size))
      : div().size(size).rounded_full().flex().items_center().justify_center().bg(node.color).child(svg("mods/gx7-overview/robot.svg").size(size * 0.58).text_color("#ffffff"));
    const waiting = status === "blocked";
    const glow = this.halo(x, y, size * (kind === "project" ? 2.5 : 2.6), waiting ? t.blocked : node.color,
      (lit ? 1 : 0.2) * (kind === "project" ? 0.45 : waiting || node.live ? 0.75 : on ? 0.6 : 0.32), waiting ? 900 : node.live ? 1900 : 0);
    const out = [glow, button(div()).child(face)
      .when(Boolean(signal), (el) => el.child(div().absolute().right(-3 * z).bottom(-3 * z).size(13 * z).rounded_full().bg(t.background.slice(0, 7)).flex().items_center().justify_center()
        .child(div().size(8 * z).rounded_full().bg(signal).when(status === "working", (dot) => dot.loop("opacity", { from: 0.35, to: 1, period: 1300 })))))];
    if (kind === "project" || z < 0.34) return out;
    // The label, on the side away from the project's mark.
    const wide = (sub ? SUBLABEL : LABEL) * 2 * z;
    const second = z < 0.7 ? null : sub ? node.sub.tool ?? "running" : node.session.doing;
    const first = 19 * Math.max(z, 0.75), next = 15 * z;
    const high = first + (second ? next : 0);
    const top = node.flip === -1 ? y - 27 * z - high : y + (sub ? 16 : 27) * z;
    out.push(div().absolute().left(x - wide / 2).top(top).w(wide).h(high).flex().flex_col().items_center().opacity(lit ? 1 : 0.22)
      .child(div().max_w(wide).h(first).truncate().text_center().text_size(clamp((sub ? 11 : 12) * z, 9, 18)).text_color(on || node.live ? t.foreground : t.muted).child(node.label))
      .when(Boolean(second), (el) => el.child(div().max_w(wide).h(next).truncate().text_center().text_size(clamp(10 * z, 7.5, 15)).text_color(sub ? t.working : tone(t, status)).child(second))));
    return out;
  }

  // What there is to know about the hovered node.
  card(t) {
    const node = this.nodes.get(this.hovered);
    if (!node || node.kind === "more") return null;
    const line = (name, value) => value ? [h_flex().gap(10).text_size(11)
      .child(div().w(54).flex_none().text_color(t.dim).child(name)).child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(value))] : [];
    const { sub, session, project } = node;
    const kids = this.links.filter((link) => link.from === node.id).length;
    // A session's latest subagents by name: its moons have none.
    const latest = node.kind === "session" ? node.own.slice(0, 5) : [];
    const time = (from, to) => { const s = Math.max(0, Math.round((to - from) / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`; };
    const rows = sub ? [...line("State", sub.state === "running" ? `running for ${time(sub.since, Date.now())}` : `${sub.state} · ${ago(sub.at)}`), ...line("Took", sub.state === "running" ? null : time(sub.since, sub.at)),
        ...line("Doing", sub.tool), ...line("Type", sub.type), ...line("Model", sub.model), ...line("From", session.name)]
      : session ? [...line("State", session.doing), ...line("Since", ago(session.since)), ...line("Agent", session.program?.name), ...line("Project", session.project.name), ...line("Sent out", node.own.length ? `${node.own.length} subagent${node.own.length > 1 ? "s" : ""}` : null)]
      : [...line("Sessions", String(kids))];
    // On the other side of the page from the node, so as not to cover it.
    const right = this.spot(node.x, node.y)[0] < this.box.width / 2;
    return v_flex().absolute().when(right, (el) => el.right(20)).when(!right, (el) => el.left(20)).bottom(right && this.free ? 56 : 20).w(300).p(13).gap(5).rounded(10).bg(alpha(t.background, 0.94)).border_1().border_color(alpha(node.color, 0.55)).shadow_lg()
      .child(div().pb(3).text_size(13).font_medium().text_color(t.foreground).child(sub?.name ?? session?.name ?? project.name))
      .children(rows)
      .when(latest.length > 0, (el) => el.child(v_flex().mt(4).pt(7).gap(4).border_t(1).border_color(t.border).children(latest.map((one) => h_flex().gap(7).items_center().text_size(11)
        .child(svg(`mods/gx7-overview/${one.state === "finished" ? "check" : "robot"}.svg`).size(11).flex_none().text_color(one.state === "running" ? t.working : t.dim))
        .child(div().flex_1().min_w(0).truncate().text_color(one.state === "running" ? t.foreground : t.muted).child(one.name))
        .child(div().flex_none().text_color(t.dim).child(one.state === "running" ? "now" : ago(one.at)))))));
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
    const nodes = [...this.nodes.values()];
    return div().id("graph").relative().size_full().overflow_hidden()
      .on_size_change((size, cx) => {
        if (this.box.width === size.width && this.box.height === size.height) return;
        this.box = { width: size.width, height: size.height };
        if (this.projects) this.plan();
        if (!this.free) this.fit(1);
        wake(cx);
        cx.notify();
      })
      .on_mouse_down("left", (e, cx) => {
        if (e.click_count === 2) { this.tidy(); wake(cx); cx.notify(); return; }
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
        // A moon or a subagent takes its session along.
        let node = this.nodes.get(held.id);
        while (node && node.kind !== "session" && node.kind !== "project") node = this.nodes.get(node.parent);
        if (node) {
          const [x, y] = this.moved.get(node.id) ?? [0, 0];
          this.moved.set(node.id, [x + dx / this.view.zoom, y + dy / this.view.zoom]);
          this.plan();
          wake(cx);
        } else {
          this.view.x += dx; this.view.y += dy;
        }
        cx.notify();
      })
      .on_mouse_up("left", (_e, cx) => drop(cx))
      .on_scroll_wheel((e, cx) => {
        const zoom = clamp(this.view.zoom * Math.exp(e.delta.y * 0.0022), 0.25, 2.2), by = zoom / this.view.zoom;
        const px = (e.local_position?.x ?? this.box.width / 2) - this.box.width / 2, py = (e.local_position?.y ?? this.box.height / 2) - this.box.height / 2;
        this.view = { zoom, x: px - (px - this.view.x) * by, y: py - (py - this.view.y) * by };
        this.free = true;
        cx.notify();
      })
      .child(this.grid(t))
      .children(this.islands.flatMap((one) => this.ground(t, one, near)))
      .children(this.links.flatMap((link) => this.wire(t, link, near)))
      .children(nodes.flatMap((node) => this.node(t, node, near, hooks)))
      .when(Boolean(card), (el) => el.child(card))
      .when(this.free, (el) => el.child(h_flex().id("graph-fit").absolute().right(20).bottom(20).h(26).px(10).items_center().rounded(7).bg(t.background.slice(0, 7))
        .border_1().border_color(t.border).text_size(11.5).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Everything back in place and in view (double-click the background)")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { this.tidy(); wake(cx); cx.notify(); }).child("Fit")));
  }
}
