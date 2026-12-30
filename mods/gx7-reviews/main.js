// The pull requests waiting for the person's review, by project. Tick some, or
// take the whole project, and a Claude Code session starts there running
// /pr-review on them; a project that isn't in the sidebar yet is opened first.
// The list itself comes from the sidebar, which asks GitHub for it.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { checking, exec, knownAgents, notify, openOverlay, pickFolder, props, run, setShared, shared, theme } from "herdr";
import { ago, projectMark } from "./look.js";
import { CHOSEN, findRepos } from "./repos.js";
import { FILTERS, menu, menuHeight } from "./menu.js";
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
    this.picked = new Set();
    this.repos = null;
    this.search = InputState.new({ placeholder: "Filter by title, number, branch…" });
    this.search.on("change", (_e, cx) => cx.notify());
    if (checking()) return;
    this.locate(cx);
    cx.timer.every(60000, (cx) => cx.notify()); // the times on screen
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

  start(repo, prs, cx) {
    const place = this.place(repo);
    if (!place?.ready || !prs.length || this.starting) return;
    this.starting = true;
    cx.spawn(async (cx) => {
      try {
        const claude = (await knownAgents().catch(() => [])).find((agent) => agent.key === "claude");
        const args = { folder: place.folder, argv: claude?.run ?? ["claude"], task: task(prs) };
        const space = this.project(place.folder)?.spaces[0];
        if (space) run("tab.new", { ...args, space, name: title(prs) });
        else run("space.new", { ...args, machine: "", tab: title(prs) });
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
    const options = choices(list, this.on, text, facet);
    const chosen = this.on[facet.key] ?? [];
    const on = chosen.length > 0;
    return h_flex().id(`f-${facet.key}`).h(28).pl(10).pr(8).gap(7).flex_none().items_center().rounded(7).border_1().cursor_pointer().text_size(12)
      .border_color(on ? t.accent : t.border).bg(on ? `${t.accent.slice(0, 7)}2e` : t.surface).hover((s) => s.bg(on ? `${t.accent.slice(0, 7)}45` : t.raised))
      .on_click(() => openOverlay({ mod: "gx7-reviews", kind: "popup", width: 230, height: menuHeight(options), props: { facet: facet.key, options } }))
      .child(div().text_color(t.dim).child(facet.label))
      .child(div().max_w(170).truncate().text_color(on ? t.foreground : t.muted).child(chosen.length > 1 ? `${chosen.length} selected` : chosen[0] ?? "Any"))
      .child(svg(I("chevron-down")).size(11).flex_none().text_color(t.dim));
  }

  row(t, pr, ready, started) {
    const on = this.picked.has(pr.url);
    const live = /^(release|main|master|production)$/.test(pr.base);
    const checks = { ok: [t.done, "Checks passing"], bad: [t.blocked, "Checks failing"], wait: [t.working, "Checks running"] }[pr.checks];
    const mono = (text, color = t.dim) => div().flex_none().font_family(MONO).text_size(10.5).text_color(color).child(text);
    const tag = (text, color) => div().flex_none().px(6).h(17).flex().items_center().rounded(5).bg(`${color.slice(0, 7)}26`).text_size(10.5).text_color(color).child(text);
    return h_flex().id(`pr-${pr.url}`).h(50).flex_none().px(12).gap(12).items_center().border_t(1).border_color(t.border).cursor_pointer()
      .when(on, (el) => el.bg(`${t.accent.slice(0, 7)}1f`)).hover((s) => s.bg(on ? `${t.accent.slice(0, 7)}2e` : t.hover))
      .on_click((_e, cx) => this.toggle([pr], cx))
      .child(this.box(t, on ? "all" : null))
      .child(div().w(44).flex_none().font_family(MONO).text_size(11.5).text_color(t.muted).child(`#${pr.number}`))
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(h_flex().w_full().min_w(0).gap(7).items_center()
          .child(div().id(`t-${pr.url}`).min_w(0).truncate().text_size(13).text_color(t.foreground).tooltip(pr.title).child(pr.title))
          .when(pr.draft, (el) => el.child(tag("Draft", t.muted)))
          .when(pr.again, (el) => el.child(tag("Review again", ORANGE)))
          .when(Boolean(started), (el) => el.child(tag(`Started ${ago(started)}`, t.working))))
        .child(h_flex().w_full().min_w(0).gap(6).items_center()
          .child(div().flex_none().text_size(11).text_color(t.muted).child(pr.author))
          .child(div().min_w(0).truncate().font_family(MONO).text_size(10.5).text_color(t.dim).child(pr.head))
          .child(svg(I("chevron-right")).size(9).flex_none().text_color(t.dim))
          .child(mono(pr.base, live ? ORANGE : t.muted))))
      .child(h_flex().w(96).flex_none().gap(6).justify_end().child(mono(`+${pr.add}`, t.done)).child(mono(`−${pr.del}`, t.blocked)))
      .child(div().id(`c-${pr.url}`).w(8).flex_none().when(Boolean(checks), (el) => el.tooltip(checks[1]).child(div().size(7).rounded_full().bg(checks[0]))))
      .child(div().w(30).flex_none().flex().justify_end().child(mono(ago(pr.at))))
      .child(div().id(`open-${pr.url}`).size(24).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim)
        .hover((s) => s.bg(t.raised).text_color(t.foreground)).tooltip("Open on GitHub")
        .on_click((_e, cx) => { cx.stop_propagation(); exec("open", [pr.url]).catch(() => {}); }).child(svg(M("external")).size(12)))
      .when(ready, (el) => el.child(this.button(t, `go-${pr.url}`, "Review", (cx) => this.start(pr.repo, [pr], cx), { tip: `Start a session on #${pr.number}` })));
  }

  group(t, repo, prs, everything, started) {
    const place = this.place(repo);
    const open = this.project(place?.folder);
    const name = repo.split("/").pop();
    const chosen = everything.filter((pr) => pr.repo === repo && this.picked.has(pr.url));
    const here = prs.filter((pr) => this.picked.has(pr.url)).length;
    const whole = prs.filter((pr) => !pr.draft); // drafts only when ticked
    const take = chosen.length ? chosen : whole;
    const button = this.repos === null ? div().text_size(11.5).text_color(t.dim).child("Looking for its folder…")
      : !place ? this.button(t, `find-${repo}`, "Choose its folder…", (cx) => this.choose(repo, cx), { tip: "This repo was not found on this computer" })
      : !place.ready ? div().text_size(11.5).text_color(t.dim).child("No /pr-review command in this project")
      : !take.length ? div()
      : this.button(t, `all-${repo}`, chosen.length ? `Review ${chosen.length} selected` : whole.length > 1 ? `Review all ${whole.length}` : "Review", (cx) => this.start(repo, take, cx),
        { solid: true, tip: open ? "Start one session in this project" : "Open this project and start one session" });
    return v_flex().flex_none().rounded(10).border_1().border_color(t.border).bg(t.surface).overflow_hidden()
      .child(h_flex().id(`repo-${repo}`).h(48).flex_none().px(12).gap(12).items_center().cursor_pointer().hover((s) => s.bg(t.hover))
        .tooltip("Select every pull request shown").on_click((_e, cx) => this.toggle(prs, cx))
        .child(this.box(t, here === prs.length ? "all" : here ? "some" : null))
        .child(projectMark(open ?? { name, color: "#94a3b8" }, 26, M("house")))
        .child(v_flex().flex_1().min_w(0)
          .child(div().w_full().truncate().text_size(13.5).font_medium().text_color(t.foreground).child(open?.name ?? name))
          .child(div().w_full().truncate().text_size(10.5).text_color(t.dim).child(open || !place ? repo : `${repo} · not in the sidebar yet`)))
        .child(div().flex_none().font_family(MONO).text_size(11).text_color(t.dim).child(`${prs.length} PR${prs.length === 1 ? "" : "s"}`))
        .child(button))
      .children(prs.map((pr) => this.row(t, pr, Boolean(place?.ready), started[pr.url])));
  }

  render() {
    if (props()?.facet) return menu(props());
    const t = theme();
    this.on = shared(FILTERS) ?? {};
    const data = shared("gx7.reviews") ?? { list: [], total: 0, at: 0, failed: false };
    const text = this.search.value() ?? "";
    const list = filtered(data.list, this.on, text);
    const started = shared(STARTED) ?? {};
    const narrowed = Boolean(text.trim()) || Object.values(this.on).some((values) => values.length);
    const picked = data.list.filter((pr) => this.picked.has(pr.url)).length;
    const link = (id, label, act) => div().id(id).flex_none().text_size(11.5).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { act(); cx.notify(); }).child(label);
    const empty = data.failed ? "GitHub did not answer. Check that `gh` is installed and signed in."
      : !data.at ? "Asking GitHub…" : data.list.length ? "Nothing matches these filters" : "No pull request is waiting for your review";
    return v_flex().size_full().p(18).gap(14)
      .child(h_flex().flex_none().gap(10).items_center()
        .child(svg(M("pull")).size(17).flex_none().text_color(t.accent))
        .child(div().flex_none().text_size(16).font_medium().text_color(t.foreground).child("Waiting for your review"))
        .child(div().flex_none().font_family(MONO).text_size(11.5).text_color(t.dim).child(narrowed ? `${list.length} of ${data.total}` : String(data.total)))
        .child(div().flex_1())
        .when(picked > 0, (el) => el.child(link("clear-picked", `${picked} selected · clear`, () => this.picked.clear())))
        .when(narrowed, (el) => el.child(link("clear-filters", "Clear filters", () => { setShared(FILTERS, {}); this.search.set_value(""); })))
        .child(h_flex().w(250).h(30).flex_none().px(10).gap(8).items_center().rounded(8).border_1().border_color(t.border).bg(t.surface)
          .child(svg(I("search")).size(12).flex_none().text_color(t.dim))
          .child(Input.new(this.search).flex_1().h_full().text_size(12).text_color(t.foreground)))
        .child(div().id("reviews-refresh").size(30).flex_none().flex().items_center().justify_center().rounded(8).text_color(t.muted).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(data.at ? `Updated ${ago(data.at)}: click to ask again` : "Ask GitHub again")
          .on_click((_e, cx) => this.refresh(cx)).child(svg(M("refresh")).size(14))))
      .when(data.list.length > 0, (el) => el.child(h_flex().flex_none().flex_wrap().gap(8).items_center()
        .children(FACETS.map((facet) => this.facet(t, data.list, text, facet)))))
      .child(v_flex().id("reviews-list").flex_1().min_h(0).pr(12).gap(14).overflow_y_scrollbar()
        .when(!list.length, (el) => el.child(div().py(40).w_full().flex().justify_center().text_size(13).text_color(t.dim).child(empty)))
        .children(byRepo(list).map(([repo, prs]) => this.group(t, repo, prs, data.list, started)))
        .when(data.total > data.list.length && data.list.length > 0, (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${data.total - data.list.length} more on GitHub`))));
  }
}
