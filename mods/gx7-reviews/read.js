// One pull request as the page shows it: asked of GitHub through the person's
// own `gh`, and turned into what is drawn. Nothing here writes to GitHub.

import { exec } from "herdr";

const WHO = "login";
const ASKED = "requestedReviewer { ... on User { login } ... on Team { slug } }";
const QUERY = `query($url: URI!) { resource(url: $url) { ... on PullRequest {
  number title url state isDraft body createdAt baseRefName headRefName headRefOid additions deletions changedFiles mergeable mergeStateStatus reviewDecision
  author { ${WHO} }
  labels(first: 20) { nodes { name color } } assignees(first: 10) { nodes { ${WHO} } } milestone { title }
  reviewRequests(first: 20) { nodes { ${ASKED} } }
  latestOpinionatedReviews(first: 30) { nodes { state author { ${WHO} } } }
  latestReviews(first: 30) { nodes { state author { ${WHO} } } }
  closingIssuesReferences(first: 10) { nodes { number title url } }
  total: commits { totalCount }
  commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { totalCount nodes { __typename
    ... on CheckRun { name status conclusion detailsUrl startedAt completedAt checkSuite { workflowRun { workflow { name } } } }
    ... on StatusContext { context state targetUrl description } } } } } } }
  reviewThreads(last: 100) { totalCount nodes { id isResolved isOutdated path line originalLine diffSide resolvedBy { ${WHO} }
    comments(first: 50) { totalCount nodes { id body createdAt url diffHunk author { ${WHO} } pullRequestReview { id } } } } }
  timelineItems(last: 200, itemTypes: [PULL_REQUEST_COMMIT, PULL_REQUEST_REVIEW, ISSUE_COMMENT, REVIEW_REQUESTED_EVENT, REVIEW_DISMISSED_EVENT, READY_FOR_REVIEW_EVENT, CONVERT_TO_DRAFT_EVENT, HEAD_REF_FORCE_PUSHED_EVENT, BASE_REF_CHANGED_EVENT, MERGED_EVENT, CLOSED_EVENT, REOPENED_EVENT, RENAMED_TITLE_EVENT]) {
    pageInfo { hasPreviousPage } nodes { __typename
    ... on PullRequestCommit { commit { oid abbreviatedOid messageHeadline committedDate url author { name user { ${WHO} } } statusCheckRollup { state } } }
    ... on PullRequestReview { id state body submittedAt url author { ${WHO} } }
    ... on IssueComment { id body createdAt url isMinimized author { ${WHO} } }
    ... on ReviewRequestedEvent { createdAt actor { ${WHO} } ${ASKED} }
    ... on ReviewDismissedEvent { createdAt actor { ${WHO} } }
    ... on ReadyForReviewEvent { createdAt actor { ${WHO} } }
    ... on ConvertToDraftEvent { createdAt actor { ${WHO} } }
    ... on HeadRefForcePushedEvent { createdAt actor { ${WHO} } }
    ... on BaseRefChangedEvent { createdAt actor { ${WHO} } previousRefName currentRefName }
    ... on MergedEvent { createdAt actor { ${WHO} } mergeRefName }
    ... on ClosedEvent { createdAt actor { ${WHO} } }
    ... on ReopenedEvent { createdAt actor { ${WHO} } }
    ... on RenamedTitleEvent { createdAt actor { ${WHO} } currentTitle } } }
} } }`;

const name = (who) => who?.login ?? who?.slug ?? "ghost";
const FAILED = ["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"];

export function result(state) {
  if (state === "SUCCESS") return "ok";
  if (FAILED.includes(state)) return "bad";
  return ["SKIPPED", "NEUTRAL", "STALE"].includes(state) ? "skip" : "wait";
}

function check(one) {
  if (one.__typename === "StatusContext") return { name: one.context, group: one.description ?? "", result: result(one.state), url: one.targetUrl, took: null };
  return { name: one.name, group: one.checkSuite?.workflowRun?.workflow?.name ?? "", result: one.status === "COMPLETED" ? result(one.conclusion) : "wait", url: one.detailsUrl,
    took: one.startedAt && one.completedAt ? Math.max(0, Date.parse(one.completedAt) - Date.parse(one.startedAt)) : null };
}

// Someone asked again waits again, whatever they said before; a comment only
// counts for who gave no verdict.
export function reviewers(pr) {
  const found = new Map();
  for (const one of pr.latestReviews.nodes) if (name(one.author) !== name(pr.author)) found.set(name(one.author), one.state);
  for (const one of pr.latestOpinionatedReviews.nodes) found.set(name(one.author), one.state);
  for (const one of pr.reviewRequests.nodes) if (one.requestedReviewer) found.set(name(one.requestedReviewer), "ASKED");
  return [...found].map(([who, state]) => ({ who, state }));
}

const SAID = {
  ReviewRequestedEvent: (e) => `asked ${name(e.requestedReviewer)} for a review`,
  ReviewDismissedEvent: () => "dismissed a review",
  ReadyForReviewEvent: () => "marked this as ready for review",
  ConvertToDraftEvent: () => "turned this into a draft",
  HeadRefForcePushedEvent: () => "force-pushed the branch",
  BaseRefChangedEvent: (e) => `changed the base from ${e.previousRefName} to ${e.currentRefName}`,
  MergedEvent: (e) => `merged this into ${e.mergeRefName}`,
  ClosedEvent: () => "closed this",
  ReopenedEvent: () => "reopened this",
  RenamedTitleEvent: (e) => `renamed this to “${e.currentTitle}”`,
};

export function readPull(text) {
  const pr = JSON.parse(text).data?.resource;
  if (!pr?.number) throw new Error("GitHub did not find it");
  const threads = pr.reviewThreads.nodes.map((one) => ({ id: one.id, resolved: one.isResolved, by: one.resolvedBy ? name(one.resolvedBy) : null, outdated: one.isOutdated, path: one.path,
    line: one.line, was: one.originalLine, side: one.diffSide, hunk: one.comments.nodes[0]?.diffHunk ?? "", review: one.comments.nodes[0]?.pullRequestReview?.id ?? null, more: one.comments.totalCount - one.comments.nodes.length,
    comments: one.comments.nodes.map((c) => ({ id: c.id, who: name(c.author), at: Date.parse(c.createdAt), body: c.body, url: c.url })) }));
  const timeline = [], commits = [], placed = new Set();
  const merged = pr.timelineItems.nodes.some((one) => one.__typename === "MergedEvent");
  for (const one of pr.timelineItems.nodes) {
    const kind = one.__typename;
    if (kind === "PullRequestCommit") {
      const c = one.commit;
      const commit = { id: c.oid, short: c.abbreviatedOid, text: c.messageHeadline, at: Date.parse(c.committedDate), url: c.url, who: c.author?.user?.login ?? c.author?.name ?? "ghost", result: c.statusCheckRollup ? result(c.statusCheckRollup.state) : null };
      commits.push(commit);
      if (timeline.at(-1)?.kind === "commits") timeline.at(-1).list.push(commit);
      else timeline.push({ kind: "commits", id: c.oid, list: [commit] });
    } else if (kind === "PullRequestReview") {
      const own = threads.filter((thread) => thread.review === one.id);
      for (const thread of own) placed.add(thread.id);
      // Answering in a thread also makes a review, with nothing in it.
      if (one.state === "COMMENTED" && !one.body.trim() && !own.length) continue;
      timeline.push({ kind: "review", id: one.id, who: name(one.author), at: one.submittedAt ? Date.parse(one.submittedAt) : 0, state: one.state, body: one.body, url: one.url, threads: own });
    } else if (kind === "IssueComment") {
      timeline.push({ kind: "comment", id: one.id, who: name(one.author), at: Date.parse(one.createdAt), body: one.body, url: one.url, hidden: one.isMinimized });
    } else if (SAID[kind] && !(kind === "ClosedEvent" && merged)) {
      timeline.push({ kind: "event", type: kind, id: `${kind}-${timeline.length}`, who: name(one.actor), at: Date.parse(one.createdAt), text: SAID[kind](one) });
    }
  }
  const loose = threads.filter((thread) => !placed.has(thread.id));
  if (loose.length) timeline.push({ kind: "threads", id: "loose", threads: loose });
  const contexts = pr.commits.nodes[0]?.commit.statusCheckRollup?.contexts;
  const order = { bad: 0, wait: 1, ok: 2, skip: 3 };
  return { number: pr.number, title: pr.title, url: pr.url, body: pr.body, who: name(pr.author), at: Date.parse(pr.createdAt), oid: pr.headRefOid,
    state: pr.state === "MERGED" ? "merged" : pr.state === "CLOSED" ? "closed" : pr.isDraft ? "draft" : "open",
    base: pr.baseRefName, head: pr.headRefName, add: pr.additions, del: pr.deletions, files: pr.changedFiles, total: pr.total.totalCount,
    conflict: pr.mergeable === "CONFLICTING", unsure: pr.mergeable === "UNKNOWN", gate: pr.mergeStateStatus, decision: pr.reviewDecision,
    labels: pr.labels.nodes, assignees: pr.assignees.nodes.map(name), milestone: pr.milestone?.title ?? null, issues: pr.closingIssuesReferences.nodes,
    reviewers: reviewers(pr), checks: (contexts?.nodes ?? []).map(check).sort((a, b) => order[a.result] - order[b.result] || a.name.localeCompare(b.name)), moreChecks: (contexts?.totalCount ?? 0) - (contexts?.nodes.length ?? 0),
    threads, moreThreads: pr.reviewThreads.totalCount - threads.length, timeline, commits, earlier: pr.timelineItems.pageInfo.hasPreviousPage };
}

async function gh(args, timeout) {
  const r = await exec("gh", ["api", ...args], { timeout });
  if (r.code !== 0) throw new Error(r.stderr.trim().split("\n")[0] || "GitHub did not answer");
  return r.stdout;
}

export const askPull = async (url) => readPull(await gh(["graphql", "-f", `query=${QUERY}`, "-f", `url=${url}`], 30000));

// GitHub sends no patch for a binary file, nor for one that changed too much.
export async function askFiles(repo, number) {
  const text = await gh([`repos/${repo}/pulls/${number}/files?per_page=100`, "--paginate", "--jq", ".[] | {path: .filename, was: .previous_filename, status, add: .additions, del: .deletions, patch}"], 60000);
  return text.split("\n").filter(Boolean).map((line) => JSON.parse(line)).sort((a, b) => (a.path < b.path ? -1 : 1));
}

const LONG = 1500; // a longer line is a minified file, and slow to lay out

// Text draws a tab as nothing: pad each to the next 4-column stop.
function clean(line) {
  const text = line.length > LONG ? `${line.slice(0, LONG)}…` : line;
  if (!text.includes("\t")) return text;
  const pieces = text.split("\t"), last = pieces.pop();
  return pieces.map((s) => s.padEnd(s.length - (s.length % 4) + 4)).join("") + last;
}

export function patchRows(patch) {
  let old = 0, now = 0;
  const rows = [];
  for (const line of (patch ?? "").split("\n")) {
    const at = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (at) { old = +at[1]; now = +at[2]; rows.push({ kind: "@", text: line }); continue; }
    const kind = line[0], text = clean(line.slice(1));
    if (kind === "+") rows.push({ kind, now: now++, text });
    else if (kind === "-") rows.push({ kind, old: old++, text });
    else if (kind === " ") rows.push({ kind, old: old++, now: now++, text });
  }
  return rows;
}

// The row a conversation hangs from; -1 when the diff no longer shows its line.
export const rowOf = (rows, thread) => (thread.outdated || !thread.line ? -1
  : rows.findIndex((row) => (thread.side === "LEFT" ? row.old : row.now) === thread.line && row.kind !== "@"));
