// The pull requests, in any repo, that ask for the person's review or changed
// since it (GitHub doesn't ask again when a push drops a review), and the
// person's own open ones: asked of GitHub through their own `gh`, for the
// button's count and the page behind it.

import { exec, setShared, shared, window } from "herdr";
import { checks } from "./pulls.js";
import { verdict } from "./session-prs.js";

const EVERY = 120000;
const SOON = 15000; // GitHub works out conflicts only when asked, and answers later
const COMMON = `number title url isDraft baseRefName headRefName updatedAt additions deletions author { login } repository { nameWithOwner }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }`;
const QUERY = `query {
  viewer { login }
  waiting: search(query: "is:pr is:open archived:false review-requested:@me sort:updated-desc", type: ISSUE, first: 100) { issueCount nodes { ... on PullRequest { ${COMMON} viewerLatestReview { submittedAt } } } }
  reviewed: search(query: "is:pr is:open archived:false reviewed-by:@me -author:@me -review-requested:@me sort:updated-desc", type: ISSUE, first: 50) { nodes { ... on PullRequest { ${COMMON}
    headRefOid viewerLatestReview { submittedAt } reviews(last: 60) { nodes { state author { login } commit { oid } } } } } }
  mine: search(query: "is:pr is:open archived:false author:@me sort:updated-desc", type: ISSUE, first: 50) { issueCount nodes { ... on PullRequest { ${COMMON}
    headRefOid mergeable mergeStateStatus reviewDecision reviewThreads(first: 100) { nodes { isResolved } }
    latestOpinionatedReviews(first: 20) { nodes { state author { __typename login } } } latestReviews(first: 20) { nodes { author { __typename login } } }
    reviewRequests(first: 20) { nodes { requestedReviewer { ... on User { login } ... on Team { slug } } } }
    repo: repository { viewerPermission mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed } } } } }`;

const basic = (pr) => ({ number: pr.number, title: pr.title, url: pr.url, repo: pr.repository.nameWithOwner, base: pr.baseRefName, head: pr.headRefName,
  author: pr.author?.login ?? "ghost", draft: pr.isDraft, add: pr.additions, del: pr.deletions, at: Date.parse(pr.updatedAt),
  checks: checks([pr.commits.nodes[0]?.commit.statusCheckRollup].filter(Boolean)) });

function own(pr, me) {
  const asked = pr.reviewRequests.nodes.map((one) => one.requestedReviewer).filter(Boolean);
  const people = [...pr.latestOpinionatedReviews.nodes, ...pr.latestReviews.nodes].map((one) => one.author).filter((who) => who?.__typename === "User" && who.login !== me);
  return { ...basic(pr), oid: pr.headRefOid, conflict: pr.mergeable === "CONFLICTING", unsure: pr.mergeable === "UNKNOWN", gate: pr.mergeStateStatus,
    state: verdict({ state: "OPEN", isDraft: pr.isDraft, reviewDecision: pr.reviewDecision, latestReviews: pr.latestOpinionatedReviews.nodes, reviewRequests: asked }),
    threads: pr.reviewThreads.nodes.filter((thread) => !thread.isResolved).length,
    asked: asked.map((one) => one.login ?? one.slug), reviewers: [...new Set([...people, ...asked].map((one) => one.login).filter(Boolean))],
    may: ["WRITE", "MAINTAIN", "ADMIN"].includes(pr.repo.viewerPermission),
    how: pr.repo.mergeCommitAllowed ? "merge" : pr.repo.squashMergeAllowed ? "squash" : "rebase" };
}

// Why a pull request already reviewed needs another look: the review was
// dismissed, or it asked for changes (or only commented) and commits came
// after. An approval that still stands needs nothing, and answering a comment
// is not a verdict.
export function back(pr, me) {
  const own = pr.reviews.nodes.filter((one) => one.author?.login === me && one.state !== "PENDING");
  const last = own.findLast((one) => one.state !== "COMMENTED") ?? own.at(-1);
  if (!last || last.state === "APPROVED") return null;
  if (last.state === "DISMISSED") return "dropped";
  if (last.commit?.oid === pr.headRefOid) return null;
  return last.state === "CHANGES_REQUESTED" ? "changes" : "commented";
}

const seen = (pr) => (pr.viewerLatestReview ? Date.parse(pr.viewerLatestReview.submittedAt) : 0);

export function readReviews(text) {
  const { viewer, waiting, reviewed, mine } = JSON.parse(text).data;
  const asked = waiting.nodes.filter((pr) => pr?.url).map((pr) => ({ ...basic(pr), again: Boolean(pr.viewerLatestReview), seen: seen(pr) }));
  const returned = reviewed.nodes.filter((pr) => pr?.url).map((pr) => ({ ...basic(pr), again: true, back: back(pr, viewer.login), seen: seen(pr) })).filter((pr) => pr.back);
  return { total: waiting.issueCount + returned.length, list: [...asked, ...returned].sort((a, b) => b.at - a.at),
    mineTotal: mine.issueCount, mine: mine.nodes.filter((pr) => pr?.url).map((pr) => own(pr, viewer.login)) };
}

export class Reviews {
  // Asks when the last answer is old, or when the page wants a new one.
  look(cx) {
    if (this.busy || window()?.visible === false) return;
    const asked = shared("gx7.reviews.ask") ?? 0;
    if (Date.now() - (this.at ?? 0) < (this.wait ?? EVERY) && asked <= this.at) return;
    this.busy = true;
    this.at = Date.now();
    cx.spawn(async () => {
      try {
        const r = await exec("gh", ["api", "graphql", "-f", `query=${QUERY}`], { timeout: 25000 });
        if (r.code !== 0) throw new Error(r.stderr);
        const read = readReviews(r.stdout);
        // Once sooner, not for as long as GitHub stays unsure.
        this.wait = this.wait !== SOON && read.mine.some((pr) => pr.unsure) ? SOON : EVERY;
        setShared("gx7.reviews", { ...read, at: Date.now(), failed: false });
      } catch {
        // The last list stays; the page says so only when there is none.
        this.wait = EVERY;
        const last = shared("gx7.reviews");
        setShared("gx7.reviews", last?.at && !last.failed ? last : { list: [], total: 0, mine: [], mineTotal: 0, at: Date.now(), failed: true });
      } finally {
        this.busy = false;
      }
    });
  }
}
