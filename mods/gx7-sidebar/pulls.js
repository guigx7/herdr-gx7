// The open pull requests of the projects on screen, and how their checks are
// going, asked of GitHub through the person's own `gh`. Nothing is asked for a
// project without a GitHub remote, or while the window is out of sight.

import { exec, window } from "herdr";

const EVERY = 90000;
const LATER = 600000; // no gh, not signed in, or not a GitHub repo

const failed = new Set(["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"]);

// "ok", "bad", "wait" or null when the pull request has no checks.
export function checks(rollup) {
  if (!rollup?.length) return null;
  if (rollup.some((c) => failed.has(c.conclusion || c.state))) return "bad";
  return rollup.some((c) => (c.status && c.status !== "COMPLETED") || c.state === "PENDING" || c.state === "EXPECTED") ? "wait" : "ok";
}

export class Pulls {
  constructor() {
    this.repos = new Map(); // "[machine, top]" -> { at, busy, list, web }
  }

  // Asks again for the repos whose answer is old.
  look(tops, cx) {
    if (window()?.visible === false) return;
    for (const { machine, top } of tops) {
      const key = JSON.stringify([machine, top]);
      const repo = this.repos.get(key) ?? { at: 0, wait: 0, busy: false, list: [], web: null };
      this.repos.set(key, repo);
      if (repo.busy || Date.now() - repo.at < repo.wait) continue;
      repo.busy = true;
      cx.spawn(async (cx) => {
        try {
          const r = await exec("gh", ["pr", "list", "--state", "open", "--limit", "30", "--json", "number,title,url,headRefName,isDraft,reviewDecision,statusCheckRollup"], { cwd: top, on: machine, timeout: 20000 });
          if (r.code !== 0) throw new Error(r.stderr);
          repo.list = JSON.parse(r.stdout).map((pr) => ({ number: pr.number, title: pr.title, url: pr.url, branch: pr.headRefName,
            draft: pr.isDraft, review: pr.reviewDecision, checks: checks(pr.statusCheckRollup) }));
          repo.web = repo.list[0]?.url.replace(/\/pull\/\d+$/, "/pulls") ?? null;
          repo.wait = EVERY;
        } catch {
          repo.list = [];
          repo.wait = LATER;
        }
        repo.at = Date.now();
        repo.busy = false;
        cx.notify();
      });
    }
  }

  of(machine, top) {
    return this.repos.get(JSON.stringify([machine, top])) ?? { list: [], web: null };
  }
}
