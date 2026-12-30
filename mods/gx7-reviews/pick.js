// What the filters let through, and how many each choice would show.

const plain = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export const FACETS = [
  { key: "base", label: "Merges into", of: (pr) => pr.base },
  { key: "author", label: "Author", of: (pr) => pr.author },
  { key: "checks", label: "Checks", of: (pr) => ({ ok: "Passing", bad: "Failing", wait: "Running" })[pr.checks] ?? "None" },
  { key: "kind", label: "Review", of: (pr) => (pr.draft ? "Draft" : pr.again ? "Again" : "First") },
];

// `on` is facet -> chosen values; none chosen lets everything through.
export function filtered(list, on, text, except = null) {
  const words = plain(text ?? "").split(/\s+/).filter(Boolean);
  return list.filter((pr) => FACETS.every((f) => f.key === except || !on[f.key]?.length || on[f.key].includes(f.of(pr)))
    && words.every((word) => plain(`#${pr.number} ${pr.title} ${pr.head} ${pr.base} ${pr.author} ${pr.repo}`).includes(word)));
}

// A facet's choices with their counts, the most common first. A chosen one
// stays in sight even when nothing matches it any more.
export function choices(list, on, text, facet) {
  const count = new Map((on[facet.key] ?? []).map((value) => [value, 0]));
  for (const pr of filtered(list, on, text, facet.key)) count.set(facet.of(pr), (count.get(facet.of(pr)) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function byRepo(list) {
  const groups = new Map();
  for (const pr of list) groups.set(pr.repo, [...(groups.get(pr.repo) ?? []), pr]);
  return [...groups].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
}

export const task = (prs) => `/pr-review ${prs.map((pr) => pr.number).sort((a, b) => a - b).join(" ")}`;
export const title = (prs) => (prs.length > 3 ? `Review ${prs.length} PRs` : `Review ${prs.map((pr) => `#${pr.number}`).sort().join(" ")}`);
