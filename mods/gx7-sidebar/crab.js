// Claude's little figure, acting out what its session is doing: typing on a
// laptop while it edits, a magnifier while it searches, waving when it needs
// the person. A scene is 32 units square, drawn with plain boxes.
//
// All of it moves natively (loop, spin, frames), so this script never runs for
// it. The resting scenes draw little: slow frames(), and the coffee break moves
// one step per `beat`, which the sidebar counts.

import { div, svg } from "gpui-kit";

const INK = "#22131a", PAPER = "#fff3cf";
const STEAM = ["(", ")", "(", " ", " ", " "];
const M = (name) => `mods/gx7-sidebar/${name}.svg`;

// Each draws with the pen `p` below. Motions are [property, from, to, ms there and back].
const SCENES = {
  think: (p) => [p.shade(8, 15),
    p.group(6, 14, null, p.legs(3, 3), p.box(13, 10, 2, 3, "#fff", ["height", 3, 1.4, 380]), p.arm(-1, 5), p.arm(1, 2), p.body(), p.eyes(1.6, ["left", -0.3, 1, 1800])),
    p.box(20.5, 11.5, 2.4, 2.4, "#fff", null, 1.2), p.box(14.5, 3, 14, 8, "#fff", null, 3.5),
    ...[0, 1, 2].map((i) => p.box(16.8 + i * 3.6, 6, 2.2, 2.2, p.color, p.after(0.1 + i * 0.3, 1500), 1.1))],
  search: (p) => [p.shade(7, 17),
    p.group(8, 11, null, p.legs(3), p.arm(-1, 5), p.body(), p.eyes(3.5, ["left", -1.4, 1.4, 1700])),
    p.group(8, 8, ["left", 3, 12, 1700], p.box(1.5, 1.5, 11.5, 11.5, "#d8f4ffb0", null, 5.7), p.icon("lens", 0, 0, 18, INK))],
  read: (p) => [p.shade(6, 20),
    p.group(8, 6, ["top", 6, 6.5, 1800], p.body(), p.eyes(4, ["left", -1.2, 1.2, 1400])),
    p.group(0, 0, ["top", 0, 0.4, 1800], p.box(7, 15, 18, 12.5, PAPER, null, 1), p.box(8, 16.9, 16, 2.5, "#d1343c70", ["top", 16.9, 22.3, 3800]),
      p.box(9, 17.5, 11, 1.3, "#b79a6b"), p.box(9, 20.2, 14, 1.3, "#b79a6b"), p.box(9, 22.9, 8, 1.3, "#b79a6b"), p.box(4.5, 18, 3.5, 3.2), p.box(24, 18, 3.5, 3.2))],
  edit: (p) => [p.shade(4, 24),
    p.group(8, 5, ["top", 5, 5.6, 520], p.body(), p.eyes(4, ["left", -0.8, 0.8, 1240])),
    p.box(3.5, 18, 4, 3.2, "#fff", ["top", 18, 20, 240]), p.box(24.5, 18, 4, 3.2, "#fff", ["top", 20, 18, 240]),
    p.box(7, 14, 18, 11.5, INK, null, 1.4), p.box(9, 16.3, 4, 1.5, "#8be9fd", ["width", 3, 11, 1400]),
    p.box(9, 19, 4, 1.5, "#f1fa8c", ["width", 9, 4, 2200]), p.box(9, 21.7, 4, 1.5, "#ff79c6", ["width", 2, 13, 1800]), p.box(4, 25.5, 24, 2, "#5b4650", null, 1)],
  command: (p) => [p.shade(4, 15), p.icon("gear", 15.5, 1, 16, "#ffe08a").spin(3000),
    p.group(4, 13, null,
      p.group(0, 0, ["top", 0, -0.9, 260], p.arm(-1, 4, ["top", 3, 5.2, 520]), p.arm(1, 2, ["top", 3.2, 0.5, 520]), p.body(), p.eyes(2.6)),
      ...[1, 4, 10, 13].map((x, i) => p.box(x, 10, 2, 3, "#fff", ["height", i % 2 ? 3 : 1, i % 2 ? 1 : 3, 520])))],
  team: (p) => [p.shade(1, 30),
    p.group(8, 4, ["top", 4, 4.6, 840], p.arm(-1, 4, ["top", 5, 1, 840]), p.arm(1, 4, ["top", 1, 5, 840]), p.body(), p.eyes(4, ["left", -1, 1, 1680]), p.legs(2.5)),
    p.mini(1, "#ffd166", 20, 17.4), p.mini(11.5, "#8be9fd", 17.4, 20), p.mini(22, "#ff9ecb", 20, 17.4)],
  ask: (p) => [p.shade(5, 17),
    p.group(5, 14, ["top", 14, 12.2, 660], p.legs(3), p.arm(-1, 5), p.box(16, -4, 3.2, 9, "#fff", ["top", -3, -5, 330]), p.body(), p.eyes(2.6)),
    p.group(4, 2, ["top", 2.6, 1.6, 660], p.box(0, 0, 12, 9.4, "#fff", null, 3.6), p.box(0.9, 0.9, 10.2, 7.6, "#f03e3e", null, 2.8),
      p.box(5, 2, 2, 3.2), p.box(5, 6, 2, 1.6))],
  done: (p) => [p.shade(8, 16),
    p.group(8, 14, ["left", 7.1, 8.9, 1400], p.legs(3), p.box(-3, -1, 3.2, 7), p.box(16, -1, 3.2, 7), p.body(), p.icon("smile", 2.3, 2, 4, p.color), p.icon("smile", 9.7, 2, 4, p.color)),
    p.group(0, 0, ["left", -0.9, 0.9, 1400], p.icon("star", 10, 1.4, 12, "#ffd84a", ["top", 1.4, 0.4, 700])),
    ...[[3, 6, 2, 960], [27, 5, 2, 1300], [26, 11, 1.5, 780], [5, 12, 1.5, 1120]].map(([x, y, w, ms]) => p.box(x, y, w, w, "#fff", ["opacity", 0, 1, ms]))],
  // A coffee break, a beat at a time: a look around, a look at the mug, up it
  // goes, two gulps with the eyes shut, and back down with a smile.
  idle: (p) => {
    const beat = p.beat % BEATS;
    const up = beat >= 3 && beat <= 5;
    const lean = [0, 0, 0, -0.8, -1.8, -0.8, 0, 0][beat];
    const look = [-1.4, 0, 1.4, 0.6, 0, 0, 0, 0][beat];
    const face = up ? [p.box(3, 2.6, 2.6, 1, p.color), p.box(10.4, 2.6, 2.6, 1, p.color)]
      : beat === 6 ? [p.icon("smile", 2.3, 2, 4, p.color), p.icon("smile", 9.7, 2, 4, p.color)]
      : [p.box(3, 3, 2, 3, p.color), p.box(11, 3, 2, 3, p.color)];
    return [p.shade(3, 26), p.box(4.5, 25.5, 5, 2), p.box(13.5, 25.5, 5, 2),
      p.ease("body", 4, 15.5 + lean, p.arm(-1, 5), p.body(), p.ease("eyes", look, 0, ...face)),
      p.ease("mug", up ? 9.4 : 20.4, up ? 19.4 + lean : 18,
        p.box(6.8, 1.5, 3, 4.4, "#ffe9d6", null, 1.2), p.box(0, 0, 8, 8.2, "#ffe9d6", null, 1.2), p.box(1.1, 0.9, 5.8, 1.6, "#6b3f2a"),
        p.box(up ? 6.4 : -1, 3.4, 3, 3), ...p.steam(0.8, -4.6, 0), ...p.steam(4, -4.6, 2))];
  },
  sleep: (p) => [p.shade(6, 20), p.group(8, 17, null, p.box(-3, 6, 3.2, 3), p.box(16, 6, 3.2, 3), p.body(), p.box(2.5, 5.5, 3, 1, p.color), p.box(10.5, 5.5, 3, 1, p.color)),
    p.text(17, 8.5, 7, ["z", "z", "z", " "], 900), p.text(20.5, 4, 8, [" ", "z", "z", " "], 900), p.text(24.500, 0, 9, [" ", " ", "z", " "], 900)],
};

export const BEATS = 8; // of the coffee break, about a second each

const GLIDE = { duration: 420, easing: "ease-in-out" };

function pen(size, color, beat, key) {
  const u = size / 32;
  const move = (el, motion) => {
    if (!motion) return el;
    const [property, from, to, period] = motion;
    const scale = property === "opacity" ? 1 : u;
    return el.loop(property, { from: from * scale, to: to * scale, period, easing: "ease-in-out" });
  };
  const at = (x, y) => div().absolute().left(x * u).top(y * u);
  const p = {
    color,
    beat,
    box: (x, y, w, h, fill = "#fff", motion, round = 0) => move(at(x, y).w(w * u).h(h * u).bg(fill).rounded(round * u), motion),
    group: (x, y, motion, ...children) => move(at(x, y).size(0).children(children.flat()), motion),
    // Glides to where the next beat puts it.
    ease: (id, x, y, ...children) => div().absolute().left(x * u).top(0).size(0).id(`crab-${key}-${id}-x`).transition("left", GLIDE)
      .child(div().absolute().left(0).top(y * u).size(0).id(`crab-${key}-${id}-y`).transition("top", GLIDE).children(children.flat())),
    // A curl of steam climbing three rows.
    steam: (x, y, late) => [0, 1, 2].map((row) => p.text(x, y - row * 3.4, 5.5,
      STEAM.map((_, i) => STEAM[(i - row - late + 12) % STEAM.length]), 210)),
    icon: (name, x, y, w, fill, motion) => move(svg(M(name)).absolute().left(x * u).top(y * u).size(w * u).text_color(fill), motion),
    text: (x, y, size, list, ms) => at(x, y).text_size(size * u).line_height(1.2).font_bold().text_color("#fff").frames(list, ms).child(list[0]),
    // Shows for the part of the way past `from` (0 to 1): below it the opacity is under zero.
    after: (from, ms) => ["opacity", -from * 8, (1 - from) * 8, ms],
    shade: (x, w) => p.box(x, 27, w, 1.4, "#00000047", null, 0.7),
    body: () => [p.box(0, 0, 16, 10), p.box(0, 8.6, 16, 1.4, "#e6d9de")],
    legs: (h, count = 4) => [1, 4, 10, 13].slice(0, count).map((x) => p.box(x, 10, 2, h)),
    arm: (side, y, motion) => p.box(side < 0 ? -3 : 16, y, 3.2, 3, "#fff", motion),
    eyes: (y, motion) => p.group(0, 0, motion, p.box(3, y, 2, 3, color), p.box(11, y, 2, 3, color)),
    mini: (x, fill, from, to) => p.group(x, from, ["top", from, to, 420], p.box(0, 0, 9, 5.5, fill), p.box(1.8, 1.6, 1.3, 2, INK), p.box(5.9, 1.6, 1.3, 2, INK),
      [1, 3, 5, 6.9].map((leg) => p.box(leg, 5.5, 1.4, 1.8, fill))),
  };
  return p;
}

// The tile: the session's colour with its scene. `dim` is that colour asleep.
export function crab(scene, size, color, dim, beat = 0, key = "") {
  const tile = scene === "sleep" ? dim : color;
  return div().relative().size(size).flex_none().overflow_hidden().rounded(size * 0.27).bg(tile)
    .child(svg(M("floor")).absolute().left(0).top(0).size(size).text_color("#00000033"))
    .child(div().absolute().left(0).top(0).size(size).when(scene === "sleep", (el) => el.opacity(0.7)).children(SCENES[scene](pen(size, tile, beat, key)).flat()));
}
