// The pull requests, in any repo, that ask for the person's review: asked of
// GitHub through their own `gh`, for the button's count and the page behind it.

import { exec, setShared, shared, window } from "herdr";
import { checks } from "./pulls.js";

const EVERY = 120000;
const QUERY = `query { search(query: "is:pr is:open archived:false review-requested:@me sort:updated-desc", type: ISSUE, first: 100) { issueCount nodes { ... on PullRequest {
  number title url isDraft baseRefName headRefName updatedAt additions deletions author { login } repository { nameWithOwner } viewerLatestReview { state }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } } } } }`;

export function readReviews(text) {
  const { issueCount, nodes } = JSON.parse(text).data.search;
  return { total: issueCount, list: nodes.filter((pr) => pr?.url).map((pr) => ({ number: pr.number, title: pr.title, url: pr.url, repo: pr.repository.nameWithOwner,
    base: pr.baseRefName, head: pr.headRefName, author: pr.author?.login ?? "ghost", draft: pr.isDraft, again: Boolean(pr.viewerLatestReview),
    add: pr.additions, del: pr.deletions, at: Date.parse(pr.updatedAt), checks: checks([pr.commits.nodes[0]?.commit.statusCheckRollup].filter(Boolean)) })) };
}

export class Reviews {
  // Asks when the last answer is old, or when the page wants a new one.
  look(cx) {
    if (this.busy || window()?.visible === false) return;
    const asked = shared("gx7.reviews.ask") ?? 0;
    if (Date.now() - (this.at ?? 0) < EVERY && asked <= this.at) return;
    this.busy = true;
    this.at = Date.now();
    cx.spawn(async () => {
      try {
        const r = await exec("gh", ["api", "graphql", "-f", `query=${QUERY}`], { timeout: 25000 });
        if (r.code !== 0) throw new Error(r.stderr);
        setShared("gx7.reviews", { ...readReviews(r.stdout), at: Date.now(), failed: false });
      } catch {
        // The last list stays; the page says so only when there is none.
        const last = shared("gx7.reviews");
        setShared("gx7.reviews", last?.list?.length ? last : { list: [], total: 0, at: Date.now(), failed: true });
      } finally {
        this.busy = false;
      }
    });
  }
}
