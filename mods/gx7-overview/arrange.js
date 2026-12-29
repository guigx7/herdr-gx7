// Where everything in the graph goes. Computed, not simulated: each project is
// an island with its mark in the middle and its sessions around it; what a
// session's subagents finished orbits it as moons, and the running ones stand
// in a column at its side. Every radius grows until no icon, label or link
// touches another, and the islands are then packed to fill the page.

export const HUB = 54, ICON = 46, SUB = 28, MOON = 17;
export const LABEL = 86, SUBLABEL = 60; // half the width a label may take
const RINGS = [[52, 21, 10], [73, 15.5, 14]]; // radius, degrees between moons, how many
const COLUMN = 168, ROW = 64; // between running subagents
const PAD = 24, TITLE = 26, BETWEEN = 22;
const BOW = 0.09;
const rad = (degrees) => (degrees * Math.PI) / 180;

const hit = (a, b, room = 0) => a[0] < b[2] + room && b[0] < a[2] + room && a[1] < b[3] + room && b[1] < a[3] + room;
const shift = ([x0, y0, x1, y1], x, y) => [x0 + x, y0 + y, x1 + x, y1 + y];
const around = (rects) => [Math.min(...rects.map((r) => r[0])), Math.min(...rects.map((r) => r[1])), Math.max(...rects.map((r) => r[2])), Math.max(...rects.map((r) => r[3]))];

// A link's gentle bow: its control point.
export function bow(x0, y0, x1, y1) {
  return [(x0 + x1) / 2 - (y1 - y0) * BOW, (y0 + y1) / 2 + (x1 - x0) * BOW];
}
export function along(x0, y0, x1, y1, p) {
  const [cx, cy] = bow(x0, y0, x1, y1), q = 1 - p;
  return [q * q * x0 + 2 * q * p * cx + p * p * x1, q * q * y0 + 2 * q * p * cy + p * p * y1];
}

// To a running subagent: up or down first, then level into its side, clear of
// the name under it. Its two control points, and a point on the way.
export const sweep = (x0, y0, x1, y1) => [x0 + (x1 - x0) * 0.3, y0, x0 + (x1 - x0) * 0.2, y1];
export function sweeping(x0, y0, x1, y1, p) {
  const [ax, ay, bx, by] = sweep(x0, y0, x1, y1), q = 1 - p, k = [q * q * q, 3 * q * q * p, 3 * q * p * p, p * p * p];
  return [k[0] * x0 + k[1] * ax + k[2] * bx + k[3] * x1, k[0] * y0 + k[1] * ay + k[2] * by + k[3] * y1];
}

// A session with what is around it, seen from its centre. `x`, `y` is where it
// stands from its project's mark: the label goes to the far side, so the link
// from the mark never crosses it.
function cluster(session, x, y) {
  const flip = y < -20 ? -1 : 1;
  const side = x < -20 ? -1 : 1;
  const nodes = [];
  // Moons: from the middle of the arc the label leaves free, skipping the link.
  let reach = ICON / 2 + 4;
  let left = [...session.moons];
  for (const [radius, apart, most] of RINGS) {
    if (!left.length) break;
    let link = null;
    for (let p = 1; p > 0 && link === null; p -= 0.01) {
      const [px, py] = along(0, 0, x, y, p);
      if (Math.hypot(px - x, py - y) >= radius) link = (Math.atan2(py - y, px - x) * 180) / Math.PI;
    }
    const taken = [];
    for (let i = 0; i < 40 && taken.length < Math.min(left.length, most); i++) {
      const turn = Math.ceil(i / 2) * (i % 2 ? 1 : -1) * apart;
      if (Math.abs(turn) > 111) continue;
      const angle = -90 * flip + turn;
      const off = Math.abs(((angle - link + 540) % 360) - 180);
      if (off < apart * 0.8) continue;
      taken.push(angle);
    }
    taken.forEach((angle, i) => nodes.push({ id: left[i], x: Math.cos(rad(angle)) * radius, y: Math.sin(rad(angle)) * radius }));
    left = left.slice(taken.length);
    if (taken.length) reach = radius + MOON / 2 + 3;
  }
  const rects = [flip > 0 ? [-reach, -reach, reach, 28] : [-reach, -28, reach, reach], flip > 0 ? [-LABEL, 25, LABEL, 66] : [-LABEL, -66, LABEL, -25]];
  // Running subagents, theirs further out, away from the label.
  let row = 0;
  const stand = (id, depth) => {
    const spot = { id, x: side * COLUMN * depth, y: -flip * ROW * row };
    nodes.push(spot);
    rects.push([spot.x - SUBLABEL, spot.y - 17, spot.x + SUBLABEL, spot.y + 45]);
    const own = session.running.filter((sub) => sub.parent === id);
    own.forEach((sub, i) => { if (i) row += 1; stand(sub.id, depth + 1); });
  };
  session.running.filter((sub) => !sub.parent).forEach((sub, i) => { if (i) row += 1; stand(sub.id, 1); });
  return { flip, nodes, rects };
}

// One project: its mark at 0,0 and its sessions evenly around, as near as fits.
export function island(project) {
  const n = project.sessions.length;
  const start = n % 2 ? (n === 1 ? 0 : -90) : n % 4 === 0 ? 180 / n : 0;
  const hub = [-HUB / 2 - 8, -HUB / 2 - 8, HUB / 2 + 8, HUB / 2 + 8];
  for (let radius = n === 1 ? 118 : 138; ; radius += 6) {
    const placed = project.sessions.map((session, i) => {
      const angle = rad(start + (360 / n) * i);
      const x = Math.cos(angle) * radius * 1.28, y = Math.sin(angle) * radius;
      const own = cluster(session, x, y);
      return { id: session.id, x, y, flip: own.flip, nodes: own.nodes, rects: own.rects.map((rect) => shift(rect, x, y)) };
    });
    const clear = placed.every((a, i) => a.rects.every((rect) => !hit(rect, hub, 4))
      && placed.every((b, j) => i === j || (
        (j < i || a.rects.every((ra) => b.rects.every((rb) => !hit(ra, rb, 12))))
        && [...Array(24).keys()].every((k) => { const [px, py] = along(0, 0, a.x, a.y, k / 23); return b.rects.every((rb) => !hit([px, py, px, py], rb, 5)); }))));
    if (!clear && radius < 3000) continue;
    const [x0, y0, x1, y1] = around([hub, ...placed.flatMap((one) => one.rects)]);
    return { id: project.id, sessions: placed, box: [x0 - PAD, y0 - PAD - TITLE, x1 + PAD, y1 + PAD] };
  }
}

function orders(list) {
  if (list.length < 2) return [list];
  return list.flatMap((one, i) => orders(list.filter((_, j) => j !== i)).map((rest) => [one, ...rest]));
}

// Sets the islands down in this order, each where the whole stays largest on
// the page.
function settle(islands, page) {
  const down = [];
  const size = (rects) => { const [x0, y0, x1, y1] = around(rects); return Math.max((x1 - x0) / page.width, (y1 - y0) / page.height) * 1e4 + Math.sqrt((x1 - x0) * (y1 - y0)) * 0.5; };
  for (const one of islands) {
    const w = one.box[2] - one.box[0], h = one.box[3] - one.box[1];
    if (!down.length) { down.push({ one, at: [0, 0, w, h] }); continue; }
    let best = null;
    for (const { at: [x0, y0, x1, y1] } of down) {
      for (const [x, y] of [y0, (y0 + y1 - h) / 2, y1 - h].flatMap((y) => [[x1 + BETWEEN, y], [x0 - BETWEEN - w, y]])
        .concat([x0, (x0 + x1 - w) / 2, x1 - w].flatMap((x) => [[x, y1 + BETWEEN], [x, y0 - BETWEEN - h]]))) {
        const at = [x, y, x + w, y + h];
        if (down.some((other) => hit(at, other.at, BETWEEN - 1))) continue;
        const score = size([...down.map((other) => other.at), at]);
        if (!best || score < best.score - 1e-6) best = { at, score };
      }
    }
    down.push({ one, at: best.at });
  }
  return { down, score: size(down.map(({ at }) => at)) };
}

// projects: [{ id, sessions: [{ id, moons: [id], running: [{ id, parent }] }] }]
// -> { spots: id -> { x, y, flip? }, boxes: project id -> [x0, y0, x1, y1],
//      rects: session id -> what it takes, order }. `before` is the order of
// last time: kept unless another is clearly better, so islands stay put.
export function arrange(projects, page, before = []) {
  const islands = projects.map(island);
  if (!islands.length) return { spots: new Map(), boxes: new Map(), rects: new Map(), order: [] };
  const area = ({ box }) => (box[2] - box[0]) * (box[3] - box[1]);
  const big = [...islands].sort((a, b) => area(b) - area(a) || (a.id < b.id ? -1 : 1));
  let best = null;
  for (const order of islands.length <= 5 ? orders(big) : [big]) {
    const tried = settle(order, page);
    if (!best || tried.score < best.score - 1e-6) best = tried;
  }
  if (before.length === islands.length && islands.every(({ id }) => before.includes(id))) {
    const same = settle([...islands].sort((a, b) => before.indexOf(a.id) - before.indexOf(b.id)), page);
    if (same.score < best.score * 1.12) best = same;
  }
  const spots = new Map(), boxes = new Map(), rects = new Map();
  for (const { one, at } of best.down) {
    const x = at[0] - one.box[0], y = at[1] - one.box[1];
    boxes.set(one.id, at);
    spots.set(one.id, { x, y });
    for (const session of one.sessions) {
      spots.set(session.id, { x: x + session.x, y: y + session.y, flip: session.flip });
      rects.set(session.id, session.rects.map((rect) => shift(rect, x, y)));
      for (const node of session.nodes) spots.set(node.id, { x: x + session.x + node.x, y: y + session.y + node.y });
    }
  }
  return { spots, boxes, rects, order: best.down.map(({ one }) => one.id) };
}
