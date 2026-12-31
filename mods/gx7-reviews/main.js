// The pull requests waiting for the person's review, by project. Tick some, or
// take the whole project, and a Claude Code session starts there running
// /pr-review on them; a project that isn't in the sidebar yet is opened first.
// A second tab holds the person's own pull requests: merge the approved ones, or
// start a session that fixes what is wrong. The eye opens one here, with its
// conversation, checks and diff (pull.js). The lists come from the sidebar,
// which asks GitHub for them.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { checking, exec, knownAgents, notify, openOverlay, pickFolder, props, run, setShared, shared, theme, window } from "herdr";
import { ago, projectMark } from "./look.js";
import { CHOSEN, findRepos } from "./repos.js";
import { FILTERS, menu, menuHeight } from "./menu.js";
import { STATES, canMerge, fixTask, problems } from "./mine.js";
import { PullPage } from "./pull.js";
import { FACETS, byRepo, choices, filtered, task, title } from "./pick.js";

const I = (name) => `mods/workspace-chrome/${name}.svg`;
const M = (name) => `mods/gx7-reviews/${name}.svg`;
const STARTED = "gx7.reviews.started"; // url -> when a review was started here
const ORANGE = "#ff9f43";
const MONO = "Geist Mono";

export default class GX7Reviews extends View {
  init(_props, cx) {
    if (props()?.facet) return; // a filter's dropdown
    this.on = {};
    this.tab = localStorage.getItem("gx7.reviews.tab") === "mine" ? "mine" : "waiting";
    this.sure = null; // the pull request whose merge waits for a yes
    this.merging = new Set();
    this.merged = new Set(); // GitHub's search takes a while to let go of them
    this.picked = new Set();
    this.pull = null; // the pull request open in the page
    this.repos = null;
    this.search = InputState.new({ placeholder: "Filter by title, number, branch…" });
    this.search.on("change", (_e, cx) => cx.notify());
    if (checking()) return;
    this.locate(cx);
    cx.timer.every(60000, (cx) => { if (window()?.visible !== false) this.pull?.load(cx); cx.notify(); }); // and the times on screen
  }

  locate(cx) {
    cx.spawn(async (cx) => {
      this.repos = await findRepos().catch(() => new Map());
      cx.notify();
    });
  }

  refresh(cx) {
    setShared("gx7.reviews.ask", Date.now());
    this.locate(cx);
  }

  place(repo) {
    return this.repos?.get(repo.toLowerCase()) ?? null;
  }

  // The open project a repo's folder belongs to.
  project(folder) {
    return (shared("gx7.projects") ?? []).find((p) => !p.machine && folder && p.top === folder) ?? null;
  }

  choose(repo, cx) {
    cx.spawn(async (cx) => {
      const folder = await pickFolder({ prompt: `Folder of ${repo}` }).catch(() => null);
      if (!folder) return;
      setShared(CHOSEN, { ...(shared(CHOSEN) ?? {}), [repo]: folder });
      this.repos = await findRepos().catch(() => this.repos);
      if (!this.place(repo)) notify({ title: `That folder is not a checkout of ${repo}` });
      cx.notify();
    });
  }

  // One session on these pull requests, in their project.
  start(repo, prs, words, name, cx) {
    const place = this.place(repo);
    if (!place || !prs.length || this.starting) return;
    this.starting = true;
    cx.spawn(async (cx) => {
      try {
        const claude = (await knownAgents().catch(() => [])).find((agent) => agent.key === "claude");
        const args = { folder: place.folder, argv: claude?.run ?? ["claude"], task: words };
        const space = this.project(place.folder)?.spaces[0];
        if (space) run("tab.new", { ...args, space, name });
        else run("space.new", { ...args, machine: "", tab: name });
        const old = Object.entries(shared(STARTED) ?? {}).filter(([, at]) => Date.now() - at < 7 * 86400000);
        setShared(STARTED, { ...Object.fromEntries(old), ...Object.fromEntries(prs.map((pr) => [pr.url, Date.now()])) });
        for (const pr of prs) this.picked.delete(pr.url);
        run("layout.select", { stack: "main-stack", child: "work" });
      } finally {
        this.starting = false;
        cx.notify();
      }
    });
  }

  review(repo, prs, cx) {
    if (this.place(repo)?.ready) this.start(repo, prs, task(prs), title(prs), cx);
  }

  // Merges what is on screen and nothing newer, by the repo's own rules: GitHub
  // refuses what its protection doesn't allow, and the branch stays.
  merge(pr, cx) {
    if (this.merging.has(pr.url)) return;
    this.sure = null;
    this.merging.add(pr.url);
    cx.notify();
    cx.spawn(async (cx) => {
      let wrong = null;
      try {
        const r = await exec("gh", ["pr", "merge", pr.url, `--${pr.how}`, "--match-head-commit", pr.oid], { timeout: 60000 });
        if (r.code !== 0) wrong = r.stderr.trim() || "GitHub refused it";
      } catch (error) {
        wrong = String(error?.message ?? error);
      }
      this.merging.delete(pr.url);
      if (wrong) notify({ title: `#${pr.number} was not merged`, body: wrong.slice(0, 300), level: "error" });
      else { this.merged.add(pr.url); notify({ title: `#${pr.number} merged into ${pr.base}`, level: "success" }); }
      setShared("gx7.reviews.ask", Date.now());
      cx.notify();
    });
  }

  toggle(prs, cx) {
    const all = prs.every((pr) => this.picked.has(pr.url));
    for (const pr of prs) if (all) this.picked.delete(pr.url); else this.picked.add(pr.url);
    cx.notify();
  }

  box(t, state) {
    return div().size(15).flex_none().rounded(4).border_1().flex().items_center().justify_center()
      .border_color(state ? t.accent : t.dim).bg(state ? t.accent : "#00000000")
      .when(state === "all", (el) => el.child(svg(I("check")).size(11).text_color("#ffffff")))
      .when(state === "some", (el) => el.child(div().w(7).h(2).rounded(1).bg("#ffffff")));
  }

  button(t, id, text, act, { solid = false, tip = null } = {}) {
    return h_flex().id(id).h(26).px(11).flex_none().items_center().rounded(7).border_1().text_size(12).font_medium().cursor_pointer()
      .bg(solid ? t.solid : t.surface).border_color(solid ? t.solid : t.border).text_color(solid ? t.solid_foreground : t.muted)
      .hover((s) => (solid ? s.opacity(0.88) : s.bg(t.raised).text_color(t.foreground)))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((_e, cx) => { cx.stop_propagation(); act(cx); }).child(text);
  }

  // A filter's button: what it holds, and its choices a click away.
  facet(t, list, text, facet) {
    const options = choices(FACETS[this.tab], list, this.on, text, facet);
    const chosen = this.on[facet.key] ?? [];
    const on = chosen.length > 0;
    return h_flex().id(`f-${facet.key}`).h(28).pl(10).pr(8).gap(7).flex_none().items_center().rounded(7).border_1().cursor_pointer().text_size(12)
      .border_color(on ? t.accent : t.border).bg(on ? `${t.accent.slice(0, 7)}2e` : t.surface).hover((s) => s.bg(on ? `${t.accent.slice(0, 7)}45` : t.raised))
      .on_click(() => openOverlay({ mod: "gx7-reviews", kind: "popup", width: 230, height: menuHeight(options), props: { tab: this.tab, facet: facet.key, options } }))
      .child(div().text_color(t.dim).child(facet.label))
      .child(div().max_w(170).truncate().text_color(on ? t.foreground : t.muted).child(chosen.length > 1 ? `${chosen.length} selected` : chosen[0] ?? "Any"))
      .child(svg(I("chevron-down")).size(11).flex_none().text_color(t.dim));
  }

  // Passed, failed or still running.
  checks(t, pr) {
    const [icon, color, tip] = { ok: ["check", t.done, "Checks passed"], bad: ["x", t.blocked, "Checks failed"], wait: [null, "#f5c542", "Checks running"] }[pr.checks] ?? [null, null, "No checks"];
    return div().id(`c-${pr.url}`).size(16).flex_none().flex().items_center().justify_center().tooltip(tip)
      .when(Boolean(color), (el) => el.child(icon ? svg(I(icon)).size(14).text_color(color) : div().size(8).rounded_full().bg(color)));
  }

  look(pr, cx) {
    this.sure = null;
    this.pull = new PullPage(pr);
    this.pull.load(cx);
    cx.notify();
  }

  // The open one, with the buttons its row has.
  single(t, all) {
    const own = (all.mine ?? []).find((pr) => pr.url === this.pull.url && !this.merged.has(pr.url));
    const asked = (all.list ?? []).find((pr) => pr.url === this.pull.url);
    const place = this.place(this.pull.repo);
    return this.pull.draw(t, (cx) => { this.pull = null; this.sure = null; cx.notify(); }, own ? this.acts(t, own, place)
      : asked && place?.ready ? [this.button(t, "pull-review", "Review", (cx) => this.review(asked.repo, [asked], cx), { solid: true, tip: `Start a session on #${asked.number}` })] : []);
  }

  // Merge and fix, for the person's own.
  acts(t, pr, place) {
    if (this.merging.has(pr.url)) return [div().flex_none().text_size(11.5).text_color(t.dim).child("Merging…")];
    // The way out takes the place the click came from.
    if (this.sure === pr.url) return [
      this.button(t, `yes-${pr.url}`, `Merge into ${pr.base}`, (cx) => this.merge(pr, cx), { solid: true, tip: { merge: "Merge commit", squash: "Squash and merge", rebase: "Rebase and merge" }[pr.how] }),
      this.button(t, `no-${pr.url}`, "Cancel", (cx) => { this.sure = null; cx.notify(); })];
    const wrong = problems(pr);
    return [
      ...(wrong.length && place ? [this.button(t, `fix-${pr.url}`, "Fix", (cx) => this.start(pr.repo, [pr], fixTask(pr), `Fix #${pr.number}`, cx), { tip: "Start a session that fixes it, answers the comments and asks for review again" })] : []),
      ...(canMerge(pr) ? [this.button(t, `merge-${pr.url}`, "Merge", (cx) => { this.sure = pr.url; cx.notify(); }, { solid: !wrong.length, tip: `Merge into ${pr.base}` })] : [])];
  }

  row(t, pr, place, started) {
    const mine = this.tab === "mine";
    const on = !mine && this.picked.has(pr.url);
    const live = /^(release|main|master|production)$/.test(pr.base);
    const mono = (text, color = t.dim) => div().flex_none().font_family(MONO).text_size(10.5).text_color(color).child(text);
    const tag = (text, color, tip = null) => div().id(`tag-${text}-${pr.url}`).flex_none().px(6).h(17).flex().items_center().rounded(5).bg(`${color.slice(0, 7)}26`).text_size(10.5).text_color(color)
      .when(Boolean(tip), (el) => el.tooltip(tip)).child(text);
    const see = () => { exec("open", [pr.url]).catch(() => {}); };
    const tone = { changes: t.blocked, waiting: ORANGE, approved: t.done, draft: t.muted }[pr.state];
    return h_flex().id(`pr-${pr.url}`).h(50).flex_none().px(12).gap(12).items_center().border_t(1).border_color(t.border).cursor_pointer()
      .when(on, (el) => el.bg(`${t.accent.slice(0, 7)}1f`)).hover((s) => s.bg(on ? `${t.accent.slice(0, 7)}2e` : t.hover))
      .on_click((_e, cx) => (mine ? see() : this.toggle([pr], cx)))
      .when(!mine, (el) => el.child(this.box(t, on ? "all" : null)))
      .child(div().w(44).flex_none().font_family(MONO).text_size(11.5).text_color(t.muted).child(`#${pr.number}`))
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(h_flex().w_full().min_w(0).gap(7).items_center()
          .child(div().id(`t-${pr.url}`).min_w(0).truncate().text_size(13).text_color(t.foreground).tooltip(pr.title).child(pr.title))
          .when(mine, (el) => el.child(tag(STATES[pr.state], tone, pr.state === "waiting" && pr.asked.length ? `Asked: ${pr.asked.join(", ")}` : null)))
          .when(mine && pr.conflict, (el) => el.child(tag("Conflict", t.blocked, `Conflicts with ${pr.base}`)))
          .when(mine && pr.threads > 0, (el) => el.child(tag(`${pr.threads} open`, t.muted, "Conversations not resolved yet")))
          .when(pr.draft && pr.state !== "draft", (el) => el.child(tag("Draft", t.muted)))
          .when(Boolean(pr.again), (el) => el.child(tag(pr.back === "dropped" ? "Review dropped" : pr.back ? "New commits" : "Review again", ORANGE,
            { dropped: "Your review no longer counts", changes: "New commits since you asked for changes", commented: "New commits since your comments" }[pr.back] ?? null)))
          .when(Boolean(started), (el) => el.child(tag(`Started ${ago(started)}`, t.working))))
        .child(h_flex().w_full().min_w(0).gap(6).items_center()
          .when(!mine, (el) => el.child(div().flex_none().text_size(11).text_color(t.muted).child(pr.author)))
          .child(div().min_w(0).truncate().font_family(MONO).text_size(10.5).text_color(t.dim).child(pr.head))
          .child(svg(I("chevron-right")).size(9).flex_none().text_color(t.dim))
          .child(mono(pr.base, live ? ORANGE : t.muted))))
      .child(h_flex().w(96).flex_none().gap(6).justify_end().child(mono(`+${pr.add}`, t.done)).child(mono(`−${pr.del}`, t.blocked)))
      .child(this.checks(t, pr))
      .child(div().w(30).flex_none().flex().justify_end().child(mono(ago(pr.at))))
      .child(div().id(`eye-${pr.url}`).size(24).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.muted)
        .hover((s) => s.bg(t.raised).text_color(t.foreground)).tooltip("See it here: conversation, checks and diff")
        .on_click((_e, cx) => { cx.stop_propagation(); this.look(pr, cx); }).child(svg(M("eye")).size(14)))
      .child(div().id(`open-${pr.url}`).size(24).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim)
        .hover((s) => s.bg(t.raised).text_color(t.foreground)).tooltip("Open on GitHub")
        .on_click((_e, cx) => { cx.stop_propagation(); see(); }).child(svg(M("external")).size(12)))
      .when(mine, (el) => el.child(h_flex().min_w(68).flex_none().gap(6).justify_end().items_center().children(this.acts(t, pr, place))))
      .when(!mine && Boolean(place?.ready), (el) => el.child(this.button(t, `go-${pr.url}`, "Review", (cx) => this.review(pr.repo, [pr], cx), { tip: `Start a session on #${pr.number}` })));
  }

  group(t, repo, prs, everything, started) {
    const mine = this.tab === "mine";
    const place = this.place(repo);
    const open = this.project(place?.folder);
    const name = repo.split("/").pop();
    const chosen = everything.filter((pr) => pr.repo === repo && this.picked.has(pr.url));
    const here = prs.filter((pr) => this.picked.has(pr.url)).length;
    const whole = prs.filter((pr) => !pr.draft); // drafts only when ticked
    const take = chosen.length ? chosen : whole;
    const button = this.repos === null ? div().text_size(11.5).text_color(t.dim).child("Looking for its folder…")
      : !place ? this.button(t, `find-${repo}`, "Choose its folder…", (cx) => this.choose(repo, cx), { tip: "This repo was not found on this computer" })
      : mine ? div()
      : !place.ready ? div().text_size(11.5).text_color(t.dim).child("No /pr-review command in this project")
      : !take.length ? div()
      : this.button(t, `all-${repo}`, chosen.length ? `Review ${chosen.length} selected` : whole.length > 1 ? `Review all ${whole.length}` : "Review", (cx) => this.review(repo, take, cx),
        { solid: true, tip: open ? "Start one session in this project" : "Open this project and start one session" });
    return v_flex().flex_none().rounded(10).border_1().border_color(t.border).bg(t.surface).overflow_hidden()
      .child(h_flex().id(`repo-${repo}`).h(48).flex_none().px(12).gap(12).items_center()
        .when(!mine, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover))
          .tooltip("Select every pull request shown").on_click((_e, cx) => this.toggle(prs, cx))
          .child(this.box(t, here === prs.length ? "all" : here ? "some" : null)))
        .child(projectMark(open ?? { name, color: "#94a3b8" }, 26, M("house")))
        .child(v_flex().flex_1().min_w(0)
          .child(div().w_full().truncate().text_size(13.5).font_medium().text_color(t.foreground).child(open?.name ?? name))
          .child(div().w_full().truncate().text_size(10.5).text_color(t.dim).child(open || !place ? repo : `${repo} · not in the sidebar yet`)))
        .child(div().flex_none().font_family(MONO).text_size(11).text_color(t.dim).child(`${prs.length} PR${prs.length === 1 ? "" : "s"}`))
        .child(button))
      .children(prs.map((pr) => this.row(t, pr, place, started[pr.url] > (pr.seen ?? 0) ? started[pr.url] : null)));
  }

  render() {
    if (props()?.facet) return menu(props());
    const t = theme();
    const mine = this.tab === "mine";
    this.on = shared(FILTERS[this.tab]) ?? {};
    const all = shared("gx7.reviews") ?? { list: [], total: 0, at: 0, failed: false };
    if (this.pull) return this.single(t, all);
    const own = (all.mine ?? []).filter((pr) => !this.merged.has(pr.url));
    const gone = (all.mine ?? []).length - own.length;
    const data = { at: all.at, failed: all.failed, list: mine ? own : all.list, total: mine ? (all.mineTotal ?? 0) - gone : all.total };
    const facets = FACETS[this.tab];
    const text = this.search.value() ?? "";
    const list = filtered(facets, data.list, this.on, text);
    const started = shared(STARTED) ?? {};
    const narrowed = Boolean(text.trim()) || Object.values(this.on).some((values) => values.length);
    const picked = mine ? 0 : data.list.filter((pr) => this.picked.has(pr.url)).length;
    const link = (id, label, act) => div().id(id).flex_none().text_size(11.5).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { act(); cx.notify(); }).child(label);
    const empty = data.failed ? "GitHub did not answer. Check that `gh` is installed and signed in."
      : !data.at ? "Asking GitHub…" : data.list.length ? "Nothing matches these filters" : mine ? "You have no open pull request" : "No pull request is waiting for your review";
    return v_flex().size_full().p(18).gap(14)
      .child(h_flex().flex_none().gap(10).items_center()
        .child(svg(M("pull")).size(17).flex_none().text_color(t.accent))
        .children([["waiting", "Waiting for your review", all.total], ["mine", "My PRs", (all.mineTotal ?? 0) - gone]].map(([key, label, total]) => {
          const here = key === this.tab;
          return h_flex().id(`tab-${key}`).h(32).px(11).gap(8).flex_none().items_center().rounded(8).cursor_pointer().bg(here ? t.raised : "#00000000")
            .hover((s) => s.bg(here ? t.raised : t.hover)).on_click((_e, cx) => { this.tab = key; this.sure = null; localStorage.setItem("gx7.reviews.tab", key); cx.notify(); })
            .child(div().text_size(14).font_medium().text_color(here ? t.foreground : t.muted).child(label))
            .child(div().font_family(MONO).text_size(11).text_color(t.dim).child(here && narrowed ? `${list.length} of ${total}` : String(total)));
        }))
        .child(div().flex_1())
        .when(picked > 0, (el) => el.child(link("clear-picked", `${picked} selected · clear`, () => this.picked.clear())))
        .when(narrowed, (el) => el.child(link("clear-filters", "Clear filters", () => { setShared(FILTERS[this.tab], {}); this.search.set_value(""); })))
        .child(h_flex().w(250).h(30).flex_none().px(10).gap(8).items_center().rounded(8).border_1().border_color(t.border).bg(t.surface)
          .child(svg(I("search")).size(12).flex_none().text_color(t.dim))
          .child(Input.new(this.search).flex_1().h_full().text_size(12).text_color(t.foreground)))
        .child(div().id("reviews-refresh").size(30).flex_none().flex().items_center().justify_center().rounded(8).text_color(t.muted).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(data.at ? `Updated ${ago(data.at)}: click to ask again` : "Ask GitHub again")
          .on_click((_e, cx) => this.refresh(cx)).child(svg(M("refresh")).size(14))))
      .when(data.list.length > 0, (el) => el.child(h_flex().flex_none().flex_wrap().gap(8).items_center()
        .children(facets.map((facet) => this.facet(t, data.list, text, facet)))))
      .child(v_flex().id("reviews-list").flex_1().min_h(0).pr(12).gap(14).overflow_y_scrollbar()
        .when(!list.length, (el) => el.child(div().py(40).w_full().flex().justify_center().text_size(13).text_color(t.dim).child(empty)))
        .children(byRepo(list).map(([repo, prs]) => this.group(t, repo, prs, data.list, started)))
        .when(data.total > data.list.length && data.list.length > 0, (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${data.total - data.list.length} more on GitHub`))));
  }
}
