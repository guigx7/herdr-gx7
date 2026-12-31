// One pull request, open in the page: the conversation with its reviews, the
// commits, the checks and the diff, laid out as on GitHub. Reads only; the
// buttons that act on it are the list's own, handed in by the page.

import { div, list, svg } from "gpui-kit";
import { v_flex, h_flex, v_virtual_list, Scrollbar, TextView } from "gpui-base";
import { exec, settings } from "herdr";
import { ago, ink } from "./look.js";
import { askFiles, askPull, patchRows, rowOf } from "./read.js";
import { parts } from "./words.js";

const I = (name) => `mods/workspace-chrome/${name}.svg`;
const M = (name) => `mods/gx7-reviews/${name}.svg`;
const ORANGE = "#ff9f43";
const YELLOW = "#f5c542";
const PURPLE = "#a371f7";
const MONO = "Geist Mono";
const COLORS = ["#6366f1", "#0ea5e9", "#14b8a6", "#22c55e", "#eab308", "#f97316", "#ef4444", "#ec4899", "#a855f7", "#64748b"];
const HUNK = 5; // lines of code shown above a conversation
const LAST = 6; // commits shown of a long run
const PAGE = 30; // comments, reviews and conversations drawn at first, and added at a time
const MOST = 60; // drawing more takes longer than Herdr allows a frame

const see = (url) => { if (/^https:\/\//.test(url ?? "")) exec("open", [url]).catch(() => {}); };
const soft = (color, alpha = "26") => `${color.slice(0, 7)}${alpha}`;
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const lasted = (ms) => (ms < 60000 ? `${Math.round(ms / 1000)}s` : `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`);

export class PullPage {
  constructor(pr) {
    this.url = pr.url;
    this.repo = pr.repo;
    this.number = pr.number;
    this.title = pr.title;
    this.tab = "talk";
    this.data = null;
    this.error = null;
    this.busy = false;
    this.flipped = new Set(); // what was opened or closed by hand
    this.files = null; // { oid, list, error }
    this.file = null;
    this.still = false; // drawing inside a lazy list, where nothing may take a click
    this.shown = new Map(); // a long stretch -> how much of it is drawn
    this.words = new Map(); // body -> its parts
    this.rows = new Map(); // path -> its diff, for the files in hand
  }

  load(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        this.data = await askPull(this.url);
        this.error = null;
      } catch (error) {
        this.error = String(error?.message ?? error).slice(0, 200);
      }
      this.busy = false;
      if (this.tab === "files") this.loadFiles(cx);
      cx.notify();
    });
  }

  // The diff of the commit on screen; asked again only after a push.
  loadFiles(cx) {
    const oid = this.data?.oid;
    if (!oid || this.asking || (this.files?.oid === oid && !this.files.error)) return;
    this.asking = true;
    cx.spawn(async (cx) => {
      try {
        const list = await askFiles(this.repo, this.number);
        this.files = { oid, list, error: null };
        this.rows.clear();
        if (!list.some((one) => one.path === this.file)) this.file = list[0]?.path ?? null;
      } catch (error) {
        if (!this.files?.list) this.files = { oid, list: null, error: String(error?.message ?? error).slice(0, 200) };
      }
      this.asking = false;
      cx.notify();
    });
  }

  go(tab, cx) {
    this.tab = tab;
    if (tab === "files") this.loadFiles(cx);
    cx.notify();
  }

  flip(id, cx) {
    if (!this.flipped.delete(id)) this.flipped.add(id);
    cx.notify();
  }

  showFile(path, cx) {
    this.file = path;
    this.go("files", cx);
  }

  // The way to the rest of a long stretch: here while it fits, then on GitHub.
  rest(t, id, left, what) {
    const now = this.shown.get(id) ?? PAGE;
    const here = now < MOST;
    return div().id(`rest-${id}`).flex_none().text_size(12.5).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { if (here) { this.shown.set(id, now + PAGE); cx.notify(); } else see(this.url); }).child(here ? `Show ${Math.min(left, PAGE)} of ${left} ${what}` : `${left} ${what} on GitHub`);
  }

  // ---- pieces

  press(el, act) {
    return this.still ? el : el.cursor_pointer().on_click((_e, cx) => { cx.stop_propagation(); act(cx); });
  }

  face(who, size = 24) {
    let sum = 0;
    for (const letter of who) sum = (sum * 31 + letter.codePointAt(0)) >>> 0;
    const color = COLORS[sum % COLORS.length];
    return div().size(size).flex_none().rounded_full().flex().items_center().justify_center().bg(color).text_color(ink(color)).text_size(Math.round(size * 0.42)).font_bold().child(who.slice(0, 2).toUpperCase());
  }

  tag(text, color) {
    return div().flex_none().px(7).h(19).flex().items_center().rounded(6).bg(soft(color)).text_size(11).text_color(color).child(text);
  }

  mark(t, result, size = 14) {
    const [icon, color] = { ok: ["check", t.done], bad: ["x", t.blocked], wait: [null, YELLOW], skip: [null, t.dim] }[result];
    return div().size(size).flex_none().flex().items_center().justify_center().child(icon ? svg(I(icon)).size(size).text_color(color) : div().size(7).rounded_full().bg(color));
  }

  said(t, state) {
    return { APPROVED: ["check", t.done, "Approved", "approved these changes"], CHANGES_REQUESTED: ["x", t.blocked, "Changes requested", "requested changes"], COMMENTED: [null, t.muted, "Commented", "reviewed"],
      DISMISSED: [null, t.dim, "Dismissed", "left a review, dismissed since"], ASKED: [null, ORANGE, "Awaiting review", ""] }[state] ?? [null, t.dim, "Pending", "started a review"];
  }

  text(t, id, body, empty = null) {
    if (!this.words.has(body)) this.words.set(body, parts(body));
    const list = this.words.get(body);
    if (!list.length) return empty ? div().text_size(13).text_color(t.dim).child(empty) : div();
    return this.pieces(t, id, list);
  }

  pieces(t, id, list) {
    return v_flex().w_full().min_w(0).gap(8).children(list.map((part, i) => {
      const key = `${id}-${i}`;
      if (part.text !== undefined) return div().w_full().min_w(0).text_size(13).text_color(t.foreground).child(TextView.markdown(key, part.text).raw_html(false).selectable(true));
      const open = this.still || part.open !== this.flipped.has(key);
      return v_flex().w_full().min_w(0).gap(8)
        .child(this.press(h_flex().id(`d-${key}`).w_full().min_w(0).gap(6).items_center().text_size(13).font_medium().text_color(t.muted).hover((s) => s.text_color(t.foreground)), (cx) => this.flip(key, cx))
          .child(svg(I(open ? "chevron-down" : "chevron-right")).size(11).flex_none()).child(div().min_w(0).truncate().child(part.summary)))
        .when(open, (el) => el.child(div().w_full().min_w(0).pl(12).border_l(2).border_color(t.border).child(this.pieces(t, key, part.parts))));
    }));
  }

  when(t, item) {
    const el = div().id(`at-${item.id}`).flex_none().text_size(11.5).text_color(t.dim).child(ago(item.at));
    return item.url && !this.still ? this.press(el.hover((s) => s.text_color(t.foreground)).tooltip("Open on GitHub"), () => see(item.url)) : el;
  }

  card(t, item, words, body, { color = t.border, note = null } = {}) {
    return v_flex().w_full().min_w(0).flex_none().rounded(10).border_1().border_color(color).bg(t.surface).overflow_hidden()
      .child(h_flex().h(38).flex_none().px(12).gap(8).items_center().bg(color === t.border ? t.raised : soft(color, "1f")).border_b(1).border_color(color)
        .child(this.face(item.who, 20))
        .child(div().flex_none().text_size(12.5).font_medium().text_color(t.foreground).child(item.who))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(words))
        .when(Boolean(note), (el) => el.child(this.tag(note, t.muted)))
        .child(this.when(t, item)))
      .child(div().w_full().min_w(0).px(14).py(12).child(body));
  }

  // ---- code

  codeRow(t, row) {
    const size = Math.min(settings().font_size ?? 12, 12.5);
    const number = (n) => div().w(40).flex_none().text_right().text_color(t.dim).child(n === undefined ? "" : String(n));
    if (row.kind === "@") return div().w_full().px(12).py(3).truncate().bg(soft(t.accent, "14")).text_color(t.dim).text_size(size - 1).child(row.text);
    return h_flex().w_full().min_w(0).items_start().gap(8).text_size(size).line_height(1.6)
      .when(row.kind === "+", (el) => el.bg(soft(t.ansi2, "1c"))).when(row.kind === "-", (el) => el.bg(soft(t.ansi1, "1c")))
      .child(number(row.old)).child(number(row.now))
      .child(div().w(8).flex_none().text_color(row.kind === "+" ? t.ansi2 : row.kind === "-" ? t.ansi1 : t.dim).child(row.kind.trim()))
      .child(div().flex_1().min_w(0).pr(10).text_color(t.foreground).child(row.text || " "));
  }

  code() {
    return v_flex().w_full().min_w(0).flex_none().font_family(settings().font_family ?? "JetBrains Mono");
  }

  thread(t, one, { bare = false } = {}) {
    const open = !one.resolved !== this.flipped.has(one.id);
    const parts = one.path.split("/"), file = parts.pop();
    return v_flex().w_full().min_w(0).flex_none().rounded(9).border_1().border_color(t.border).bg(t.background).overflow_hidden()
      .child(this.press(h_flex().id(`th-${one.id}`).h(34).flex_none().px(11).gap(8).items_center().bg(t.raised).hover((s) => s.bg(t.hover)), (cx) => this.flip(one.id, cx))
        .child(svg(I(open ? "chevron-down" : "chevron-right")).size(11).flex_none().text_color(t.dim))
        .child((bare ? div() : this.press(div().id(`tf-${one.id}`).tooltip(`${one.path}: open its diff`), (cx) => this.showFile(one.path, cx))).flex().items_center().flex_1().min_w(0).font_family(MONO).text_size(11.5)
          .child(div().flex_none().max_w(320).truncate().text_color(t.foreground).child(file)).child(div().flex_none().text_color(t.muted).child(one.line ?? one.was ? `:${one.line ?? one.was}` : ""))
          .child(div().min_w(0).truncate().pl(8).text_color(t.dim).child(parts.join("/"))))
        .when(one.outdated, (el) => el.child(this.tag("Outdated", t.dim)))
        .child(one.resolved ? this.tag(one.by ? `Resolved by ${one.by}` : "Resolved", PURPLE) : this.tag("Open", ORANGE)))
      .when(open && !bare && Boolean(one.hunk), (el) => el.child(this.code().py(4).border_t(1).border_color(t.border).children(patchRows(one.hunk).filter((row) => row.kind !== "@").slice(-HUNK).map((row) => this.codeRow(t, row)))))
      .when(open, (el) => el.child(v_flex().w_full().min_w(0).px(12).py(11).gap(13).border_t(1).border_color(t.border)
        .children(one.comments.map((c) => h_flex().w_full().min_w(0).gap(9).items_start().child(this.face(c.who, 22))
          .child(v_flex().flex_1().min_w(0).gap(4)
            .child(h_flex().gap(7).items_center().child(div().text_size(12.5).font_medium().text_color(t.foreground).child(c.who)).child(this.when(t, c)))
            .child(this.text(t, c.id, c.body)))))
        .when(one.more > 0, (el) => el.child(div().text_size(12).text_color(t.dim).child(`${many(one.more, "more answer")} on GitHub`)))));
  }

  // ---- the conversation

  line(t, icon, color, item, words) {
    return h_flex().w_full().min_w(0).flex_none().pl(6).gap(9).items_center()
      .child(div().size(22).flex_none().rounded_full().flex().items_center().justify_center().bg(t.raised).child(icon ? svg(icon).size(12).text_color(color) : div().size(6).rounded_full().bg(color)))
      .child(div().flex_none().text_size(12.5).font_medium().text_color(t.foreground).child(item.who))
      .child(div().min_w(0).truncate().text_size(12.5).text_color(t.muted).child(words))
      .child(this.when(t, item));
  }

  commit(t, one, id) {
    return h_flex().id(`${id}-${one.id}`).w_full().min_w(0).h(28).flex_none().px(8).gap(9).items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover)).tooltip("Open on GitHub").on_click(() => see(one.url))
      .child(this.face(one.who, 18))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(one.text))
      .child(one.result ? this.mark(t, one.result, 12) : div())
      .child(div().flex_none().font_family(MONO).text_size(11).text_color(t.dim).child(one.short))
      .child(div().w(30).flex_none().text_right().text_size(11.5).text_color(t.dim).child(ago(one.at)));
  }

  item(t, one) {
    if (one.kind === "comment") {
      if (one.hidden && !this.flipped.has(one.id)) return h_flex().id(`h-${one.id}`).flex_none().pl(6).cursor_pointer().text_size(12.5).text_color(t.dim).hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.flip(one.id, cx)).child(`Hidden comment by ${one.who} · show`);
      return this.card(t, one, "commented", this.text(t, one.id, one.body));
    }
    if (one.kind === "event") {
      const [icon, color] = { MergedEvent: [M("pull"), PURPLE], ClosedEvent: [I("x"), t.blocked], ReviewRequestedEvent: [M("eye"), ORANGE] }[one.type] ?? [null, t.dim];
      return this.line(t, icon, color, one, one.text);
    }
    if (one.kind === "commits") {
      const all = one.list.length <= LAST + 2 || this.flipped.has(one.id);
      return v_flex().w_full().min_w(0).flex_none().gap(1)
        .when(!all, (el) => el.child(div().id(`more-${one.id}`).px(8).pb(3).text_size(12).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.flip(one.id, cx)).child(`Show ${one.list.length - LAST} earlier commits`)))
        .children((all ? one.list : one.list.slice(-LAST)).map((c) => this.commit(t, c, "talk")));
    }
    if (one.kind === "threads") return v_flex().w_full().min_w(0).flex_none().gap(10).child(div().text_size(12).text_color(t.dim).child("Other conversations in the code")).children(this.threads(t, one));
    const [icon, color, , words] = this.said(t, one.state);
    const strong = one.state === "APPROVED" || one.state === "CHANGES_REQUESTED";
    return v_flex().w_full().min_w(0).flex_none().gap(10)
      .child(one.body.trim() ? this.card(t, one, words, this.text(t, one.id, one.body), strong ? { color } : {}) : this.line(t, icon && I(icon), color, one, words))
      .when(one.threads.length > 0, (el) => el.child(v_flex().w_full().min_w(0).pl(22).gap(10).children(this.threads(t, one))));
  }

  threads(t, one) {
    const n = this.shown.get(one.id) ?? PAGE;
    return [...one.threads.slice(0, n).map((thread) => this.thread(t, thread)), ...(one.threads.length > n ? [this.rest(t, one.id, one.threads.length - n, "more conversations")] : [])];
  }

  // What stands between it and the merge, in one look.
  status(t, pr) {
    const count = (result) => pr.checks.filter((one) => one.result === result).length;
    const open = pr.threads.filter((one) => !one.resolved).length;
    const asked = pr.reviewers.some((one) => one.state === "ASKED");
    const review = pr.decision === "CHANGES_REQUESTED" && !asked ? ["bad", "Changes requested"] : pr.decision === "APPROVED" ? ["ok", "Approved"]
      : pr.decision || asked ? ["wait", "Awaiting review"] : ["skip", "No review required"];
    const checks = count("bad") ? ["bad", `${many(count("bad"), "check")} failed`] : count("wait") ? ["wait", `${many(count("wait"), "check")} running`] : count("ok") ? ["ok", "Checks passed"] : ["skip", "No checks"];
    const live = pr.state === "open" || pr.state === "draft";
    const rows = [[...review, "talk"], [...checks, "checks"],
      ...(live ? [pr.conflict ? ["bad", `Conflicts with ${pr.base}`] : pr.unsure ? ["wait", "Checking for conflicts"] : ["ok", "No conflicts"]] : []),
      ...(live && pr.gate === "BEHIND" ? [["wait", `Behind ${pr.base}`]] : []),
      open ? ["wait", `${many(open, "open conversation")}`, "talk"] : ["ok", "No open conversations"]];
    return rows.map(([result, words, tab], i) => h_flex().id(`st-${i}`).w_full().min_w(0).gap(8).items_center().when(tab === "checks", (el) => el.cursor_pointer().hover((s) => s.opacity(0.8)).on_click((_e, cx) => this.go(tab, cx)))
      .child(this.mark(t, result, 13)).child(div().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(words)));
  }

  side(t, pr) {
    const box = (title, rows) => v_flex().w_full().flex_none().gap(8).pb(14).border_b(1).border_color(t.border).child(div().text_size(11.5).font_medium().text_color(t.dim).child(title)).children(rows);
    const words = (text) => div().w_full().truncate().text_size(12.5).text_color(t.foreground).child(text);
    return v_flex().id(`side-${this.url}`).w(236).flex_none().h_full().gap(14).overflow_y_scroll()
      .child(box("Status", this.status(t, pr)))
      .child(box("Reviewers", pr.reviewers.length ? pr.reviewers.map((one) => {
        const [icon, color, tip] = this.said(t, one.state);
        return h_flex().id(`who-${one.who}`).w_full().min_w(0).gap(8).items_center().tooltip(`${one.who}: ${tip.toLowerCase()}`).child(this.face(one.who, 20))
          .child(v_flex().flex_1().min_w(0).child(words(one.who)).child(div().text_size(11).text_color(color).child(tip)))
          .child(icon ? svg(I(icon)).size(13).flex_none().text_color(color) : div().size(8).flex_none().mr(2).rounded_full().bg(color));
      }) : [div().text_size(12.5).text_color(t.dim).child("Nobody yet")]))
      .when(pr.assignees.length > 0, (el) => el.child(box("Assignees", pr.assignees.map((who) => h_flex().w_full().min_w(0).gap(8).items_center().child(this.face(who, 20)).child(words(who))))))
      .when(pr.labels.length > 0, (el) => el.child(box("Labels", [h_flex().flex_wrap().gap(6).children(pr.labels.map((one) => {
        const dark = ink(`#${one.color}`) === "#ffffff"; // too dark to read on the page
        return this.tag(one.name, dark && settings().dark !== false ? t.foreground : `#${one.color}`);
      }))])))
      .when(Boolean(pr.milestone), (el) => el.child(box("Milestone", [words(pr.milestone)])))
      .when(pr.issues.length > 0, (el) => el.child(box("Closes", pr.issues.map((one) => div().id(`issue-${one.number}`).w_full().truncate().text_size(12.5).text_color(t.accent).cursor_pointer().tooltip(one.title).on_click(() => see(one.url)).child(`#${one.number} ${one.title}`)))));
  }

  talk(t, pr) {
    // The latest ones, counting what a review brings along.
    const room = this.shown.get("talk") ?? PAGE;
    let from = pr.timeline.length;
    for (let used = 0; from > 0; from--) {
      used += 1 + Math.min(pr.timeline[from - 1].threads?.length ?? 0, PAGE);
      if (used > room && from < pr.timeline.length) break;
    }
    return h_flex().flex_1().min_h(0).w_full().gap(20).items_start()
      .child(v_flex().id(`talk-${this.url}`).flex_1().min_w(0).h_full().pr(12).gap(14).overflow_y_scrollbar()
        .child(this.card(t, { id: "body", who: pr.who, at: pr.at, url: pr.url }, "opened this pull request", this.text(t, `body-${pr.number}`, pr.body, "No description")))
        .when(pr.earlier && !from, (el) => el.child(div().id("earlier").flex_none().text_size(12.5).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click(() => see(pr.url)).child("Earlier activity is on GitHub")))
        .when(from > 0, (el) => el.child(this.rest(t, "talk", from, "earlier")))
        .children(pr.timeline.slice(from).map((one) => this.item(t, one)))
        .when(pr.moreThreads > 0, (el) => el.child(div().flex_none().text_size(12).text_color(t.dim).child(`${many(pr.moreThreads, "older conversation")} on GitHub`))))
      .child(this.side(t, pr));
  }

  // ---- the other tabs

  panel(t, id, rows, empty) {
    return v_flex().id(id).flex_1().min_h(0).w_full().pr(12).overflow_y_scrollbar()
      .child(rows.length ? v_flex().w_full().flex_none().p(6).rounded(10).border_1().border_color(t.border).bg(t.surface).children(rows) : div().py(40).w_full().flex().justify_center().text_size(13).text_color(t.dim).child(empty));
  }

  checks(t, pr) {
    const words = { bad: "Failed", wait: "Running", skip: "Skipped" };
    return this.panel(t, `checks-${this.url}`, [...pr.checks.map((one, i) => h_flex().id(`check-${i}`).w_full().min_w(0).h(34).flex_none().px(8).gap(10).items_center().rounded(6)
      .when(Boolean(one.url), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).tooltip("Open its log on GitHub").on_click(() => see(one.url)))
      .child(this.mark(t, one.result))
      .child(div().max_w(520).min_w(0).truncate().text_size(13).text_color(one.result === "skip" ? t.muted : t.foreground).child(one.name))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(one.group))
      .child(div().flex_none().text_size(11.5).text_color(one.result === "bad" ? t.blocked : t.dim).child(words[one.result] ?? (one.took === null ? "Passed" : lasted(one.took))))),
      ...(pr.moreChecks > 0 ? [div().p(8).text_size(12).text_color(t.dim).child(`${pr.moreChecks} more on GitHub`)] : [])], "No checks ran on this commit");
  }

  diff(t, pr) {
    const found = this.files;
    if (!found?.list) return div().flex_1().w_full().pt(40).flex().justify_center().text_size(13).text_color(t.dim).child(found?.error ?? "Loading the diff…");
    const file = found.list.find((one) => one.path === this.file) ?? found.list[0];
    if (!file) return div().flex_1().w_full().pt(40).flex().justify_center().text_size(13).text_color(t.dim).child("No files changed");
    if (!this.rows.has(file.path)) this.rows.set(file.path, patchRows(file.patch));
    const rows = this.rows.get(file.path);
    const talks = new Map(); // row -> its conversations; -1 has no row
    for (const one of pr.threads) if (one.path === file.path) { const at = rowOf(rows, one); talks.set(at, [...(talks.get(at) ?? []), one]); }
    const count = new Map();
    for (const one of pr.threads) if (!one.resolved) count.set(one.path, (count.get(one.path) ?? 0) + 1);
    const color = { added: t.ansi2, removed: t.ansi1, renamed: t.accent }[file.status] ?? t.muted;
    // Lines and conversations in the order read; one of them is one row.
    const items = [...(talks.get(-1) ?? []).map((talk) => ({ talk, key: `t:${talk.id}` }))];
    rows.forEach((row, i) => { items.push({ row, key: `r${i}` }); for (const talk of talks.get(i) ?? []) items.push({ talk, key: `t:${talk.id}` }); });
    const name = `diff-${pr.oid}-${file.path}`;
    const font = settings().font_family ?? "JetBrains Mono", words = settings().ui_font ?? "Geist";
    const draw = (item) => {
      if (item.row) return div().w_full().font_family(font).child(this.codeRow(t, item.row));
      this.still = true;
      try { return div().w_full().p(10).bg(t.surface).font_family(words).child(this.thread(t, item.talk, { bare: true })); } finally { this.still = false; }
    };
    return h_flex().flex_1().min_h(0).w_full().gap(14).items_start()
      .child(div().w(290).h_full().flex_none().relative().rounded(10).border_1().border_color(t.border).bg(t.surface).overflow_hidden()
        .child(v_virtual_list(`files-${this.url}`, found.list.length, 42, (i) => found.list[i]?.path ?? String(i), (range) => found.list.slice(range.start, range.end).map((one) => {
          const dirs = one.path.split("/"), name = dirs.pop();
          const tone = { added: t.ansi2, removed: t.ansi1, renamed: t.accent }[one.status] ?? t.dim;
          return h_flex().w_full().h(42).px(11).gap(9).items_center().bg(one.path === file.path ? t.selected : "#00000000")
            .child(div().size(7).flex_none().rounded(2).bg(tone))
            .child(v_flex().flex_1().min_w(0).child(div().w_full().truncate().text_size(12.5).text_color(t.foreground).child(name)).child(div().w_full().truncate().text_size(10.5).text_color(t.dim).child(dirs.join("/"))))
            .when(count.has(one.path), (el) => el.child(this.tag(String(count.get(one.path)), ORANGE)))
            .child(v_flex().flex_none().items_end().font_family(MONO).text_size(10).child(div().text_color(t.done).child(`+${one.add}`)).child(div().text_color(t.blocked).child(`−${one.del}`)));
        })).size_full().on_item_click((path, cx) => this.showFile(path, cx)))
        .child(Scrollbar.vertical(`files-${this.url}`).viewport_from_layout().absolute().inset_0()))
      .child(v_flex().flex_1().min_w(0).h_full().rounded(10).border_1().border_color(t.border).bg(t.background).overflow_hidden()
        .child(h_flex().h(38).flex_none().px(12).gap(9).items_center().bg(t.raised).border_b(1).border_color(t.border)
          .child(div().id("diff-path").flex_1().min_w(0).truncate().font_family(MONO).text_size(12).text_color(t.foreground).tooltip(file.path).child(file.was ? `${file.was} → ${file.path}` : file.path))
          .when(file.status !== "modified", (el) => el.child(this.tag(file.status[0].toUpperCase() + file.status.slice(1), color)))
          .child(div().flex_none().font_family(MONO).text_size(11).text_color(t.done).child(`+${file.add}`)).child(div().flex_none().font_family(MONO).text_size(11).text_color(t.blocked).child(`−${file.del}`)))
        .child(items.length ? div().flex_1().min_h(0).w_full().relative()
          .child(list(name, items.length, (i) => items[i]?.key ?? String(i), (i) => (items[i] ? draw(items[i]) : div())).size_full().on_item_click((key, cx) => { if (key.startsWith("t:")) this.flip(key.slice(2), cx); }))
          .child(Scrollbar.vertical(name).absolute().inset_0())
          : div().p(16).text_size(12.5).text_color(t.dim).child(file.patch === null && file.add + file.del > 0 ? "This diff is too big for GitHub to send: open it there" : "No lines to show")));
  }

  // `acts` are the page's own buttons for this pull request.
  draw(t, back, acts) {
    const pr = this.data;
    const [state, color] = { open: ["Open", t.done], draft: ["Draft", t.muted], merged: ["Merged", PURPLE], closed: ["Closed", t.blocked] }[pr?.state] ?? ["", t.dim];
    const round = (id, icon, tip, act) => div().id(id).size(30).flex_none().flex().items_center().justify_center().rounded(8).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip).on_click((_e, cx) => act(cx)).child(svg(icon).size(14));
    const tabs = pr ? [["talk", "Conversation", pr.timeline.filter((one) => one.kind === "comment" || one.kind === "review").length], ["commits", "Commits", pr.total], ["checks", "Checks", pr.checks.length + pr.moreChecks], ["files", "Files changed", pr.files]] : [];
    return v_flex().size_full().p(18).gap(14)
      .child(h_flex().w_full().flex_none().gap(10).items_center()
        .child(round("pull-back", I("chevron-left"), "Back to the list", back))
        .child(v_flex().flex_1().min_w(0).gap(4)
          .child(h_flex().w_full().min_w(0).gap(8).items_center()
            .child(div().id("pull-title").min_w(0).truncate().text_size(16).font_medium().text_color(t.foreground).tooltip(pr?.title ?? this.title).child(pr?.title ?? this.title))
            .child(div().flex_none().text_size(16).text_color(t.dim).child(`#${this.number}`)))
          .child(h_flex().w_full().min_w(0).gap(7).items_center().text_size(12).text_color(t.muted)
            .when(Boolean(pr), (el) => el.child(this.tag(state, color)).child(div().flex_none().child(pr.who)).child(div().min_w(0).truncate().font_family(MONO).text_size(11).text_color(t.dim).child(pr.head)).child(svg(I("chevron-right")).size(9).flex_none().text_color(t.dim))
              .child(div().flex_none().font_family(MONO).text_size(11).text_color(t.muted).child(pr.base)).child(div().flex_none().pl(4).font_family(MONO).text_size(11).text_color(t.done).child(`+${pr.add}`)).child(div().flex_none().font_family(MONO).text_size(11).text_color(t.blocked).child(`−${pr.del}`)))
            .when(!pr, (el) => el.child(this.repo))))
        .children(acts)
        .child(round("pull-again", M("refresh"), this.busy ? "Asking GitHub…" : "Ask GitHub again", (cx) => { this.load(cx); cx.notify(); }))
        .child(round("pull-web", M("external"), "Open on GitHub", () => see(this.url))))
      .when(!pr, (el) => el.child(div().flex_1().w_full().pt(60).flex().justify_center().text_size(13).text_color(t.dim).child(this.error ?? "Loading the pull request…")))
      .when(Boolean(pr), (el) => el
        .child(h_flex().w_full().flex_none().gap(4).border_b(1).border_color(t.border)
          .children(tabs.map(([key, label, n]) => h_flex().id(`pull-${key}`).h(34).px(11).gap(7).items_center().cursor_pointer().border_b(2).border_color(this.tab === key ? t.accent : "#00000000").hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.go(key, cx))
            .child(div().text_size(13).text_color(this.tab === key ? t.foreground : t.muted).child(label)).child(div().font_family(MONO).text_size(11).text_color(t.dim).child(String(n)))))
          .when(Boolean(this.error), (el) => el.child(div().flex_1()).child(div().self_center().text_size(11.5).text_color(t.blocked).child("GitHub did not answer: this may be out of date"))))
        .child(this.tab === "talk" ? this.talk(t, pr) : this.tab === "checks" ? this.checks(t, pr) : this.tab === "files" ? this.diff(t, pr)
          : this.panel(t, `commits-${this.url}`, [...pr.commits].reverse().map((one) => this.commit(t, one, "all")), "No commits")));
  }
}
