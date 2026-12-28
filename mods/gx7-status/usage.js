// Claude's plan limits, as Claude Code last saw them: it keeps the numbers in
// ~/.claude.json. Nothing is asked from the network, so they are as fresh as
// the last session that looked.

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { home, readTextFile } from "herdr";

export async function readUsage() {
  const kept = JSON.parse(await readTextFile(`${home()}/.claude.json`)).cachedUsageUtilization;
  const one = (limit) => limit && typeof limit.utilization === "number"
    ? { used: Math.round(limit.utilization), resets: Date.parse(limit.resets_at) || 0 } : null;
  const session = one(kept?.utilization?.five_hour), week = one(kept?.utilization?.seven_day);
  return session || week ? { at: kept.fetchedAtMs ?? 0, session, week } : null;
}

const span = (ms) => {
  const minutes = Math.max(0, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return `${Math.floor(minutes / 1440)}d ${Math.floor((minutes % 1440) / 60)}h`;
};

export function usageMeters(t, usage) {
  const now = Date.now();
  const meter = (id, label, limit) => {
    // Past its reset, the old number no longer holds.
    const over = limit.resets && limit.resets < now;
    const used = over ? 0 : Math.min(100, limit.used);
    const color = used >= 85 ? t.blocked : used >= 60 ? t.working : t.done;
    return h_flex().id(id).flex_none().gap(5).items_center()
      .tooltip(`Claude ${label === "5h" ? "5-hour" : "weekly"} limit: ${used}% used${over ? ", reset since" : `, resets in ${span(limit.resets - now)}`} (seen ${span(now - usage.at)} ago)`)
      .child(div().child(label))
      .child(div().w(38).h(4).rounded_full().bg(t.input).overflow_hidden()
        .child(div().h_full().w(Math.max(used ? 2 : 0, Math.round(38 * used / 100))).rounded_full().bg(color)))
      .child(div().text_color(used >= 60 ? color : t.muted).child(`${used}%`));
  };
  return h_flex().flex_none().gap(10).items_center().font_family("Geist Mono").text_size(10.5)
    .when(Boolean(usage.session), (el) => el.child(meter("usage-5h", "5h", usage.session)))
    .when(Boolean(usage.week), (el) => el.child(meter("usage-7d", "7d", usage.week)));
}
