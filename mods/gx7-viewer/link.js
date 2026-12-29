// Cmd-click on a Markdown path in a terminal: open it formatted in the viewer
// beside that terminal, or as one more tab when the viewer is already there.
// Anything on another machine keeps the usual opener.

import { panes, run, setShared, shared } from "herdr";

const KEY = "gx7.viewer";

export async function handleLink({ link, source }) {
  const file = link.path;
  const { tab, pane, machine } = source;
  if (!file || machine || !tab || !pane) return "pass";

  const all = { ...(shared(KEY) ?? {}) };
  const old = all[tab];
  if (old?.on) return "pass";

  const list = [...(old?.list ?? [])];
  if (!list.includes(file)) list.push(file);
  const root = old?.root ?? (file.slice(0, file.lastIndexOf("/")) || "/");
  all[tab] = { ...old, root, on: null, list, at: list.indexOf(file), from: file };
  setShared(KEY, all);

  if (!panes().some((p) => p.mod === "gx7-viewer" && p.tab === tab)) {
    run("pane.split", { direction: "right", pane, mod: "gx7-viewer", props: { tab, file } });
  }
  return "handled";
}
