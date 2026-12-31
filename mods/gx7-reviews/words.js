// What people write on GitHub, ready for the Markdown view: it draws no HTML
// here, so <details> become parts to open, pictures become links and the other
// tags go. Code keeps every character.

const CODE = /(^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\2[`~]*[ \t]*$|$(?![\s\S]))|(`+)(?!`)[\s\S]*?[^`]\3(?!`))/m;
const TAGS = "a|abbr|b|big|center|code|dd|del|div|dl|dt|em|font|g-emoji|h[1-6]|i|ins|kbd|li|ol|p|picture|pre|relative-time|s|samp|small|source|span|strike|strong|sub|sup|table|tbody|td|tfoot|th|thead|tr|tt|u|ul|var|video";
const picture = (alt, url) => ` [🖼 ${alt.trim().replace(/[[\]]/g, "") || "image"}](${url}) `;
const attr = (tag, name) => new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(tag)?.[1] ?? "";

function plain(text) {
  return text
    .replace(/!\[([^\]]*)\]\((\S+?)(?:\s+"[^"]*")?\)/g, (_m, alt, url) => picture(alt, url))
    .replace(/<img\b[^>]*>/gi, (tag) => (attr(tag, "src") ? picture(attr(tag, "alt"), attr(tag, "src")) : ""))
    .replace(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([^<[\]]*)<\/a>/gi, (_m, url, inside) => `[${inside.trim() || url}](${url})`)
    .replace(/<(strong|b)>([^<\n]+)<\/\1>/gi, "**$2**").replace(/<(em|i)>([^<\n]+)<\/\1>/gi, "*$2*")
    // A line break inside a table would end the row.
    .replace(/^\|.*$/gm, (row) => row.replace(/<br\s*\/?>/gi, " · ")).replace(/<br\s*\/?>/gi, "\n").replace(/<hr\s*\/?>/gi, "\n---\n")
    .replace(new RegExp(`</?(?:${TAGS})(?:\\s[^<>]*)?/?>`, "gi"), "")
    // Notes robots leave for themselves.
    .replace(/^\[[\w-]+\]: #.*$/gm, "")
    .replace(/^(\s*>\s*)\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/gim, (_m, start, kind) => `${start}**${kind[0]}${kind.slice(1).toLowerCase()}**`);
}

// Runs `change` on everything that isn't code; code is set aside meanwhile.
function outsideCode(text, change) {
  const kept = [];
  let rest = text, out = "";
  for (let m = CODE.exec(rest); m; m = CODE.exec(rest)) {
    out += `${rest.slice(0, m.index)}\u0001${kept.push(m[0]) - 1}\u0002`;
    rest = rest.slice(m.index + m[0].length);
  }
  const back = (s) => s.replace(/\u0001(\d+)\u0002/g, (_m, i) => kept[i]);
  return change(out + rest, back);
}

// [{ text }] and [{ summary, open, parts }], in the order written.
export function parts(body) {
  // Comments first: a stray backtick in one would pass for code.
  const text = (body ?? "").replace(/\r\n?/g, "\n").replace(/^<!--[\s\S]*?-->/gm, "");
  return outsideCode(text, (all, back) => split(all.replace(/<!--[\s\S]*?-->/g, ""), back));
}

function split(text, back) {
  const out = [];
  const add = (piece) => { const said = back(plain(piece)).replace(/\n{3,}/g, "\n\n").trim(); if (said) out.push({ text: said }); };
  let rest = text;
  for (let start = /<details\b[^>]*>/i.exec(rest); start; start = /<details\b[^>]*>/i.exec(rest)) {
    add(rest.slice(0, start.index));
    const from = start.index + start[0].length;
    const tag = /<(\/?)details\b[^>]*>/gi;
    tag.lastIndex = from;
    let depth = 1, end = rest.length, next = rest.length;
    for (let m = tag.exec(rest); m; m = tag.exec(rest)) {
      depth += m[1] ? -1 : 1;
      if (!depth) { end = m.index; next = m.index + m[0].length; break; }
    }
    const inside = rest.slice(from, end);
    const head = /<summary\b[^>]*>([\s\S]*?)<\/summary>/i.exec(inside);
    const summary = back((head?.[1] ?? "Details").replace(/<[^>]*>/g, "")).replace(/[*`]/g, "").replace(/\s+/g, " ").trim();
    out.push({ summary: summary || "Details", open: /\sopen\b/i.test(start[0]), parts: split(head ? inside.slice(0, head.index) + inside.slice(head.index + head[0].length) : inside, back) });
    rest = rest.slice(next);
  }
  add(rest);
  return out;
}
