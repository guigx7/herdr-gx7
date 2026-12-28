// A lazy file browser for the focused pane's folder, with bounded read-only previews.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, InputState, Input } from "gpui-base";
import { spaces, panes, focused, exec, readTextFile, watchFolder, theme, settings, window, props, shared, setShared, nextCommand, checking, home, run } from "herdr";
import { fileIcon, folderIcon } from "./icons.js";

// The panels share data in one VM, but their host tasks belong to separate copies.
const scans = globalThis[Symbol.for("herdr.repoStatus.v2")] ??= new Map();

async function repoStatus(root, on, { after, visiting, urgent, allowInactive }, cx, current) {
  const repo = JSON.stringify([on, root]), now = Date.now();
  for (const [key, scan] of scans) {
    if (scan.pollAt <= now || (!scan.pollAt && scan.task.is_done())) scans.delete(key);
  }
  while (current()) {
    let scan = scans.get(repo);
    const pending = scan && !scan.pollAt && !scan.task.is_done();
    const reusable = scan?.status?.code === 0 && Date.now() < scan.pollAt
      && (scan.started >= after || (!urgent && Date.now() < scan.watchAt));
    if (!reusable && (!pending || (visiting && scan.started !== undefined && scan.started < after))) {
      if (!allowInactive && window()?.active === false) return null;
      const next = {};
      next.task = cx.spawn(async cx => {
        await cx.sleep(25); // Let both listeners for a watch batch join before starting Git.
        if (!allowInactive && window()?.active === false) return;
        next.started = Date.now();
        try {
          next.status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: root, on });
        } catch (error) {
          next.error = error;
        } finally {
          const finished = Date.now(), duration = finished - next.started;
          const delay = duration < 500 ? 0 : Math.min(60000, 5 * duration);
          next.watchAt = finished + delay;
          next.pollAt = finished + Math.max(10000, delay);
          if (next.status?.code !== 0 && scans.get(repo) === next) scans.delete(repo);
        }
      });
      scans.set(repo, next);
      scan = next;
    }
    // Resume through our own host task, so another copy's close cannot cancel our follow-up work.
    while (current() && !scan.pollAt && !scan.task.is_done()) await cx.sleep(50);
    if (!current()) return null;
    if (!scan.pollAt) continue; // The scanning copy closed or reloaded.
    return scan;
  }
  return null;
}

function location() {
  const space = spaces().find((s) => s.active), typing = focused();
  // The terminal panel and a file beside it aren't the session: keep showing the session's folder.
  const tab = space?.tabs.find((item) => item.active)?.id;
  const f = typing && (typing.pane === null || panes().some((p) => p.pane === typing.pane && p.mod)) ? panes().find((p) => p.tab === tab && p.terminal) ?? typing : typing;
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on, space: space?.id };
}
const key = () => JSON.stringify(location());
const under = (root, path) => `${root.endsWith("/") ? root : root + "/"}${path}`;
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };
const PER_FOLDER = 500, TOTAL = 5000;

async function directory(path, on) {
  const windowsDirectory = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8.
    // Links keep directory attributes even when dangling; check their target.
    // Other reparse points (OneDrive's folders) have no LinkType and are folders.
    // PowerShell reads curly single quotes as quotes too, so they're doubled like '.
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  };
  if (!on && window()?.platform === "windows" && !settings()?.wsl) return windowsDirectory();
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  let r;
  try { r = await exec("sh", ["-c", script, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsDirectory();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

// Every file under a folder, for the search: what git knows of (so nothing
// ignored), or a bounded walk outside a repo.
async function everyFile(cwd, on) {
  const git = await exec("git", ["ls-files", "-z", "-co", "--exclude-standard", "--deduplicate"], { cwd, on, timeout: 15000 }).catch(() => null);
  if (git?.code === 0) return git.stdout.split("\0").filter(Boolean);
  const skip = ["node_modules", ".git", "Library", ".Trash", ".cache", "*.photoslibrary"].flatMap((name, i) => [...(i ? ["-o"] : []), "-name", name]);
  const walk = await exec("sh", ["-c", 'cd "$1" && shift && find . "$@" 2>/dev/null | head -c 4000000', "gx7-find", cwd,
    "-maxdepth", cwd === home() ? "4" : "7", "(", ...skip, ")", "-prune", "-o", "-type", "f", "-print"], { on, timeout: 15000 });
  return walk.stdout.split("\n").slice(0, -1).map((path) => path.replace(/^\.\//, ""));
}

// Every word must be in the path; a match on the file's own name comes first.
function matches(files, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = [];
  for (const path of files) {
    const low = path.toLowerCase();
    if (!words.every((word) => low.includes(word))) continue;
    const name = low.slice(low.lastIndexOf("/") + 1);
    const rank = name === words[0] ? 0 : name.startsWith(words[0]) ? 1 : words.every((word) => name.includes(word)) ? 2 : 3;
    found.push([rank, path.length, path]);
  }
  return found.sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : 1)).map((entry) => entry[2]);
}

const RESULTS = 200;

export default class Files extends View {
  init(_props, cx) {
    this.saved = new Map();
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set(); this.marks = {};
    this.query = ""; this.index = null; this.hits = []; this.at = 0;
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Search files" });
    this.input.on("change", (_e, cx) => { this.query = this.input.value().trim(); this.at = 0; this.search(cx); });
    this.input.on("submit", (_e, cx) => { if (this.hits[this.at]) { this.show(this.hits[this.at], cx); cx.notify(); } });
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    if (!checking()) cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand().catch(() => null);
        if (command === null) return;
        if (command === "search") { this.show(null); this.input.focus(); cx.notify(); }
      }
    });
    this.refresh(cx);
    cx.timer.every(500, cx => this.refreshIfDue(cx));
  }

  // Lists the folder once, then filters as the person types.
  search(cx) {
    if (!this.query) { this.hits = []; cx.notify(); return; }
    const { key: at, cwd, on } = this.context ?? {};
    if (cwd && (this.index?.key !== at || (this.index.files && Date.now() - this.index.when > 30000))) {
      const index = { key: at, files: this.index?.key === at ? this.index.files : null, when: Date.now() };
      this.index = index;
      cx.spawn(async (cx) => {
        try { index.files = await everyFile(cwd, on); }
        catch { index.files ??= []; }
        if (this.index === index) { this.hits = this.query ? matches(index.files, this.query) : []; cx.notify(); }
      });
    }
    this.hits = this.index?.files ? matches(this.index.files, this.query) : [];
    cx.notify();
  }

  clearSearch() {
    this.query = ""; this.hits = []; this.at = 0;
    this.input.set_value("");
  }

  searchBar(t) {
    return h_flex().flex_none().px(10).pt(10).pb(4)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          if (this.query) this.clearSearch(); else { this.typing = false; this.handle.focus(); }
        } else if (e.key === "down" || e.key === "up") {
          const last = Math.min(this.hits.length, RESULTS) - 1;
          this.at = Math.max(0, Math.min(last, this.at + (e.key === "down" ? 1 : -1)));
        } else return;
        cx.stop_propagation(); cx.notify();
      })
      .child(h_flex().id("files-search").flex_1().min_w(0).h(30).px(9).gap(7).items_center().rounded(8)
        .bg(t.surface).border_1().border_color(this.typing ? t.accent : t.border).cursor_text()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(svg("mods/workspace-chrome/search.svg").size(13).flex_none().text_color(this.typing ? t.foreground : t.dim))
        .child(Input.new(this.input).flex_1().h_full().text_size(12.5).text_color(t.foreground))
        .when(Boolean(this.query), el => el.child(div().id("files-search-clear").size(18).flex_none().flex().items_center().justify_center().rounded(4)
          .text_color(t.dim).cursor_pointer().hover(s => s.bg(t.raised).text_color(t.foreground)).tooltip("Clear the search")
          .on_click((_e, cx) => { this.clearSearch(); cx.notify(); }).child(svg("mods/workspace-chrome/x.svg").size(11)))));
  }

  results(t) {
    if (!this.index?.files) return [div().p(8).text_size(12).text_color(t.dim).child("Searching…")];
    if (!this.hits.length) return [div().p(8).text_size(12).text_color(t.dim).child("No files found")];
    const rows = this.hits.slice(0, RESULTS).map((path, i) => {
      const cut = path.lastIndexOf("/"), mark = this.marks[under(this.root, path)];
      return h_flex().id(`hit-${path}`).h(38).flex_none().px(8).gap(8).items_center().rounded(7).cursor_pointer()
        .when(i === this.at, el => el.bg(t.selected)).hover(s => s.bg(t.hover)).tooltip(path)
        .on_click((e, cx) => { this.at = i; this.open(path, e, cx); cx.notify(); })
        .child(image(fileIcon(path)).w(16).h(16).flex_none())
        .child(v_flex().flex_1().min_w(0)
          .child(div().w_full().truncate().child(path.slice(cut + 1)))
          .when(cut > 0, el => el.child(div().w_full().truncate().text_size(11).text_color(t.dim).child(path.slice(0, cut)))))
        .when(Boolean(mark), el => el.child(div().text_size(11).text_color(mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked).child(mark)));
    });
    if (this.hits.length > RESULTS) rows.push(div().p(8).text_size(11).text_color(t.dim).child(`Showing ${RESULTS} of ${this.hits.length}`));
    return rows;
  }

  refreshIfDue(cx) {
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context) return;
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    if (!active || this.loading) return;
    const now = Date.now();
    if (context.catchUp || (context.dirtyAt && now >= context.watchAt) || now >= context.pollAt) this.refresh(cx);
  }

  watch(root, context, cx) {
    if (context.on || context.watch?.root === root) return;
    context.watch?.pending?.cancel();
    const watch = { root };
    context.watch = watch;
    cx.spawn(async cx => {
      try {
        while (this.context === context && context.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (paths.length && context.watch === watch && this.current(context)) {
            context.dirtyAt = Date.now() + 1;
            this.refreshIfDue(cx);
          }
        }
      } catch {
        if (context.watch === watch) context.watch = null;
      }
    });
  }

  current(context) {
    return this.context === context && key() === context.key;
  }

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const entries = await directory(path ? under(root, path) : root, on);
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  refresh(cx) {
    const { cwd, on } = location(), next = key();
    const visiting = next !== this.context?.key;
    if (visiting) {
      if (this.context) {
        this.saved.set(this.context.key, { folders: this.folders, file: this.file });
        this.context.watch?.pending?.cancel();
      }
      const saved = this.saved.get(next);
      this.context = { key: next, cwd, on, dirtyAt: 0 }; this.root = cwd; this.on = on; this.entries = new Map(); this.folders = new Set(saved?.folders);
      this.pending = new Set(); this.marks = {}; this.show(null); this.error = null; this.limited = false;
      this.loading = false;
      if (this.query) this.clearSearch();
      if (saved?.file) this.show(saved.file, cx);
    }
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading) return;
    if (context.catchUp && !context.dirtyAt) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: visiting || context.catchUp,
      allowInactive: visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        this.watch(cwd, context, cx);
        const dirtyAtListing = context.dirtyAt;
        for (const path of ["", ...this.folders]) {
          if (!this.current(context)) return;
          await this.loadFolder(path, context);
        }
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        if (!this.current(context)) return;
        const marks = {};
        let covered = dirtyAtListing;
        if (top?.code === 0) {
          const root = top.stdout.trim();
          const scan = await repoStatus(root, on, request, cx, () => this.context === context);
          if (!scan || !this.current(context)) return;
          const { status, started, pollAt, watchAt } = scan;
          context.lastStatus = started;
          context.pollAt = pollAt;
          context.watchAt = watchAt;
          covered = Math.min(dirtyAtListing, started);
          if (request.urgent && request.after > started) context.catchUp = true;
          if (status?.code === 0) for (const entry of status.stdout.split("\0").filter(Boolean).slice(0, TOTAL)) {
            const xy = entry.slice(0, 2);
            marks[under(root, entry.slice(3))] = xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M";
          }
        } else {
          context.watchAt = Date.now();
        }
        if (!this.current(context)) return;
        if (context.dirtyAt <= covered) context.dirtyAt = 0;
        this.marks = marks; this.error = null;
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) this.loading = false;
        cx.notify();
      }
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else {
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context;
        this.pending.add(path);
        cx.spawn(async cx => {
          try { await this.loadFolder(path, context); }
          catch (e) { if (this.current(context)) this.error = String(e); }
          finally { if (this.context === context) this.pending.delete(path); cx.notify(); }
        });
      }
    }
    cx.notify();
  }

  // Opens a file in a pane beside the session, with the ones already there.
  beside(path, cx) {
    const tab = spaces().find((s) => s.active)?.tabs.find((item) => item.active)?.id;
    if (!tab || !this.root) return;
    const all = shared("gx7.viewer") ?? {}, was = all[tab];
    const same = was && was.root === this.root && (was.on ?? null) === (this.on ?? null);
    const list = same ? [...was.list] : [];
    if (!list.includes(path)) list.push(path);
    const open = new Set(spaces().flatMap((s) => s.tabs.map((item) => item.id)));
    setShared("gx7.viewer", { ...Object.fromEntries(Object.entries(all).filter(([id]) => open.has(id))), [tab]: { root: this.root, on: this.on ?? null, list, at: list.indexOf(path) } });
    if (this.file) { this.show(null); cx?.notify(); }
    if (panes().some((p) => p.tab === tab && p.mod === "gx7-viewer")) return;
    const lead = panes().find((p) => p.tab === tab && p.terminal);
    run("pane.split", { direction: "right", mod: "gx7-viewer", props: { tab }, ...(lead && { pane: lead.pane }) });
  }

  // A plain click shows the file here; with Cmd it opens beside the session.
  open(path, e, cx) {
    if (e?.modifiers?.platform || e?.modifiers?.cmd) this.beside(path, cx); else this.show(path, cx);
  }

  show(path, cx) {
    this.code?.release(); this.code = null; this.file = path; this.fileError = null;
    // The status bar widens the panel while a file is open.
    if (Boolean(shared("gx7.files.open")) !== Boolean(path)) setShared("gx7.files.open", Boolean(path));
    if (!path || !cx) return;
    const context = this.context, root = this.root, on = this.on;
    cx.spawn(async cx => {
      try {
        const text = await readTextFile(under(root, path), { on });
        if (this.file !== path || !this.current(context)) return;
        if (text === null) { this.fileError = "This file is no longer available"; return; }
        if (text.includes("\0")) { this.fileError = "Binary file · no text preview"; return; }
        const t = theme(), ext = path.includes(".") ? path.split(".").pop() : "txt";
        this.code = EditorState.new({ language: LANG[ext] ?? ext, readonly: true,
          value: text.length > 400000 ? text.slice(0, 400000) + "\n… (file truncated)" : text,
          syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
      } catch { if (this.file === path && this.current(context)) this.fileError = "Cannot preview this file (binary, too large, or unreadable)"; }
      finally { cx.notify(); }
    });
  }

  rows(prefix, depth, out, t) {
    if (out.length >= TOTAL || depth > 40) return out;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path), mark = this.marks[under(this.root, path)];
      out.push(h_flex().id(`file-${path}`).h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(7).cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((e, cx) => entry.dir ? this.toggle(path, cx) : this.open(path, e, cx))
        .child(entry.dir ? svg(`mods/gx7-files/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
        .child(image(entry.dir ? folderIcon(path, open) : fileIcon(path)).w(16).h(16).flex_none())
        .child(div().flex_1().min_w(0).truncate().child(entry.name))
        .when(Boolean(mark), el => el.child(div().text_size(11).text_color(mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked).child(mark))));
      if (entry.dir && open) this.rows(path, depth + 1, out, t);
    }
    return out;
  }

  render(cx) {
    if (key() !== this.context?.key) this.refresh(cx);
    else this.refreshIfDue(cx);
    const t = theme();
    const font = this.code ? settings() : null;
    const bare = props()?.bare === true;
    return v_flex().id("files").track_focus(this.handle).size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, el => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, el => el.text_size(12.5))
        .when(!bare, el => el.border_b(1).border_color(t.border))
        .when(Boolean(this.file), el => el.child(div().id("files-back").w(20).cursor_pointer().text_color(t.muted).on_click((_e, cx) => { this.show(null); cx.notify(); }).child("←")))
        .child((bare ? div().font_medium() : div().font_semibold()).child("Files"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(bare ? 12.5 : 12).text_color(t.dim).child(this.file ?? this.root?.split(/[\\/]/).pop() ?? ""))
        .when(Boolean(this.file), el => el.child(div().id("files-beside").size(24).flex_none().flex().items_center().justify_center().rounded(6)
          .text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip("Open beside the session (⌘-click a file)")
          .on_click((_e, cx) => this.beside(this.file, cx)).child(svg("mods/pane/split-right.svg").size(14)))))
      .when(!this.file && Boolean(this.root), el => el.child(this.searchBar(t)))
      .when(!this.file && Boolean(this.query), el => el.child(v_flex().id("files-hits").flex_1().min_h(0).overflow_y_scrollbar().p(6).children(this.results(t))))
      .when(!this.file && !this.query, el => el.child(v_flex().id("files-tree").flex_1().min_h(0).overflow_y_scrollbar().p(6).children(this.rows("", 0, [], t))
        .when(Boolean(this.error) || !this.entries.get("")?.length, el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
        .when(this.limited, el => el.child(div().p(8).text_size(11).text_color(t.dim).child("File list limited to 500 entries per folder and 5,000 total")))))
      .when(Boolean(this.file), el => el.child(this.code
        ? Editor.new(this.code).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0)
        : div().p(12).text_color(t.dim).child(this.fileError || "Loading file…")));
  }
}
