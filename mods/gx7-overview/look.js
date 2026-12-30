// How GX7 names and draws a session and its project. A mod can't import from
// another, so gx7-home, gx7-overview and gx7-reviews each hold this same file.

import { div, svg, image } from "gpui-kit";
import { agents, home, panes, run, shared, spaces, terminals, theme } from "herdr";

const strip = (text) => (text ?? "").replace(/^[^\p{L}\p{N}~/]+/u, "").trim();
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

export function ago(ms) {
  if (!ms) return "";
  const minutes = Math.floor((Date.now() - ms) / 60000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / 1440)}d`;
}

// White, or near-black on the pale colours.
export function ink(color) {
  const [r, g, b] = rgb(color);
  return r * 0.299 + g * 0.587 + b * 0.114 > 165 ? "#14110f" : "#ffffff";
}

// Every agent on screen or off, with its session's colour and project.
export function sessions() {
  const projects = shared("gx7.projects") ?? [];
  const palette = shared("gx7.palette") ?? {};
  const reports = new Map(terminals().map((term) => [term.address, term.report]));
  const at = new Map(panes().map((pane) => [pane.terminal, pane]));
  const tabs = new Map(spaces().flatMap((space) => space.tabs.map((tab) => [tab.id, { tab, space }])));
  return agents().map((agent) => {
    const { tab, space } = tabs.get(agent.tab) ?? {};
    const title = strip(at.get(agent.address)?.title ?? agent.title);
    const name = tab?.named ? tab.name : title && title !== agent.program?.name && !/^[~/]/.test(title) ? title : agent.program?.name ?? agent.tab_name;
    const said = strip(reports.get(agent.address)?.msg);
    const doing = agent.status === "working" ? said || "Working…" : agent.status === "blocked" ? said || "Waiting for your answer"
      : agent.status === "done" ? "Finished" : "Ready";
    return { address: agent.address, status: agent.status, program: agent.program, since: agent.since, tab: agent.tab, space: agent.space, name, doing,
      color: palette[agent.tab] ?? "#94a3b8", project: projects.find((p) => p.spaces.includes(agent.space)) ?? { id: agent.space, name: space?.name ?? "", color: "#94a3b8", spaces: [agent.space] } };
  });
}

export const tone = (t, status) => ({ working: t.working, blocked: t.blocked, done: t.done })[status] ?? t.dim;

export function goTo(session) {
  run("space.select", { id: session.space });
  run("tab.select", { id: session.tab });
  run("layout.select", { stack: "main-stack", child: "work" });
}

export function glyph(session, size) {
  const { program, color } = session;
  const own = program?.icon && !program.tint && program.key !== "claude";
  const icon = program?.icon ?? "mods/workspace-chrome/terminal.svg";
  const inner = Math.round(size * 0.68);
  return div().size(size).flex_none().flex().items_center().justify_center().rounded(Math.round(size * 0.26)).bg(color)
    .child(own ? image(icon).w(inner).h(inner) : svg(icon).size(inner).text_color(ink(color)));
}

export function projectMark(project, size, house) {
  const tile = div().size(size).flex_none().flex().items_center().justify_center().rounded(Math.round(size * 0.24)).overflow_hidden();
  if (project.emoji) return tile.bg(`${project.color}44`).text_size(Math.round(size * 0.56)).child(project.emoji);
  if (project.logo) return tile.bg("#f4f4f5").child(image(project.logo).w(size - 5).h(size - 5));
  tile.bg(project.color).text_color(ink(project.color));
  if (project.name === "~") return tile.child(svg(house).size(Math.round(size * 0.6)));
  const words = project.name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2);
  return tile.text_size(Math.round(size * 0.4)).font_bold().child(letters.toUpperCase());
}

export const person = () => shared("gx7.person") ?? home().split(/[\\/]/).filter(Boolean).pop() ?? "you";
