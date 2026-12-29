// Where a dragged project lands. Only arithmetic: main.js draws it and listens
// to the mouse.

export const GAP = 6;
export const SLOT = 42; // a project's card with its sessions folded away

// The top of each card stacked from 0, and of whatever would come next.
export function tops(heights) {
  const all = [0];
  for (const height of heights) all.push(all.at(-1) + height + GAP);
  return all;
}

// The gap nearest to a card held at `top`, between `lo` and `hi`: 0 is before
// the first of the other cards. It doesn't depend on where the gap is now, so
// it can't flicker between two places.
export function slotAt(top, heights, lo, hi) {
  const all = tops(heights);
  let best = lo;
  for (let i = lo; i <= hi; i++) if (Math.abs(all[i] - top) < Math.abs(all[best] - top)) best = i;
  return best;
}

// The space.move calls that put a project's spaces, in order, right before the
// space `before`, or after `last` when there is none. Positions count from 1.
export function moves(order, members, before, last) {
  const now = [...order];
  const out = [];
  let after = last;
  for (const id of members) {
    const from = now.indexOf(id);
    if (from === -1) continue;
    if (!before && id === after) continue; // already the end: the rest follow it
    now.splice(from, 1);
    const to = before ? now.indexOf(before) : now.indexOf(after) + 1;
    now.splice(to, 0, id);
    if (!before) after = id;
    if (to !== from) out.push({ id, index: to + 1 });
  }
  return out;
}
