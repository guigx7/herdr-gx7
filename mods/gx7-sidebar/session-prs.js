// The pull request each Claude session is about, and where its review stands.
// Claude records the pull requests a session opens or works on in its
// transcript (claude.js reads them); GitHub is asked about each through the
// person's own `gh`. Nothing is asked while the window is out of sight.

import { exec, window } from "herdr";

const EVERY = 60000;
const LATER = 600000; // no gh, not signed in, no access; or closed, which may reopen

// "merged", "closed", "changes", "approved", "draft" or "waiting".
export function verdict(pr) {
  if (pr.state === "MERGED") return "merged";
  if (pr.state === "CLOSED") return "closed";
  const reviews = pr.latestReviews ?? [];
  const by = (state) => reviews.filter((review) => review.state === state).map((review) => review.author?.login);
  // GitHub only decides where the repo requires reviews: elsewhere, the reviews do.
  const against = by("CHANGES_REQUESTED");
  const decision = pr.reviewDecision || (against.length ? "CHANGES_REQUESTED" : by("APPROVED").length ? "APPROVED" : "");
  if (decision === "CHANGES_REQUESTED") {
    // Asked to look again: it is the reviewer's turn.
    const asked = new Set((pr.reviewRequests ?? []).map((one) => one.login));
    return against.length && against.every((login) => asked.has(login)) ? "waiting" : "changes";
  }
  if (decision === "APPROVED") return "approved";
  return pr.isDraft ? "draft" : "waiting";
}

export class SessionPrs {
  constructor() {
    this.known = new Map(); // url -> { at, wait, busy, pr }
  }

  // Asks again for the pull requests whose answer is old.
  look(urls, cx) {
    if (window()?.visible === false) return;
    for (const url of new Set(urls)) {
      const one = this.known.get(url) ?? { at: 0, wait: 0, busy: false, pr: null };
      this.known.set(url, one);
      if (one.busy || Date.now() - one.at < one.wait) continue;
      one.busy = true;
      cx.spawn(async (cx) => {
        try {
          const r = await exec("gh", ["pr", "view", url, "--json", "number,title,url,state,isDraft,reviewDecision,latestReviews,reviewRequests"], { timeout: 20000 });
          if (r.code !== 0) throw new Error(r.stderr);
          const pr = JSON.parse(r.stdout);
          const state = verdict(pr);
          one.pr = { number: pr.number, title: pr.title, url: pr.url, state,
            approvals: (pr.latestReviews ?? []).filter((review) => review.state === "APPROVED").length };
          one.wait = state === "merged" ? Infinity : state === "closed" ? LATER : EVERY;
        } catch {
          one.wait = LATER; // what was known stays
        }
        one.at = Date.now();
        one.busy = false;
        cx.notify();
      });
    }
  }

  of(url) {
    return this.known.get(url)?.pr ?? null;
  }
}
