// What the filters let through, and how many each choice would show.

import { STATES } from "./mine.js";

const plain = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const BASE = { key: "base", label: "Merges into", of: (pr) => pr.base };
const CHECKS = { key: "checks", label: "Checks", of: (pr) => ({ ok: "Passing", bad: "Failing", wait: "Running" })[pr.checks] ?? "None" };
export const FACETS = {
  waiting: [BASE, { key: "author", label: "Author", of: (pr) => pr.author }, CHECKS,
    { key: "kind", label: "Review", of: (pr) => (pr.draft ? "Draft" : pr.again ? "Again" : "First") }],
  mine: [BASE, { key: "state", label: "Status", of: (pr) => STATES[pr.state] }, CHECKS,
    { key: "conflict", label: "Conflicts", of: (pr) => (pr.conflict ? "Yes" : pr.unsure ? "Unknown" : "No") }],
};

// `on` is facet -> chosen values; none chosen lets everything through.
export function filtered(facets, list, on, text, except = null) {
  const words = plain(text ?? "").split(/\s+/).filter(Boolean);
  return list.filter((pr) => facets.every((f) => f.key === except || !on[f.key]?.length || on[f.key].includes(f.of(pr)))
    && words.every((word) => plain(`#${pr.number} ${pr.title} ${pr.head} ${pr.base} ${pr.author} ${pr.repo}`).includes(word)));
}

// A facet's choices with their counts, the most common first. A chosen one
// stays in sight even when nothing matches it any more.
export function choices(facets, list, on, text, facet) {
  const count = new Map((on[facet.key] ?? []).map((value) => [value, 0]));
  for (const pr of filtered(facets, list, on, text, facet.key)) count.set(facet.of(pr), (count.get(facet.of(pr)) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function byRepo(list) {
  const groups = new Map();
  for (const pr of list) groups.set(pr.repo, [...(groups.get(pr.repo) ?? []), pr]);
  return [...groups].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
}

export const task = (prs) => `/pr-review ${prs.map((pr) => pr.number).sort((a, b) => a - b).join(" ")}`;
export const title = (prs) => (prs.length > 3 ? `Review ${prs.length} PRs` : `Review ${prs.map((pr) => `#${pr.number}`).sort().join(" ")}`);
