// A sound of its own for each project: "done" and "blocked", in one of six
// voices. Herdr plays one pair for everything, so settings.json points that
// pair at silence.mp3 and this plays instead; without that setting this stays
// quiet, and Herdr's own sounds are the only ones.

import { agents, playSound, setShared, settings, shared } from "herdr";

const FOLDER = "mods/gx7-status/sounds";
const VOICES = [1, 2, 3, 4, 5, 6];
const KEPT = "gx7.voices"; // project key -> voice

export function voiceOf(space) {
  const all = shared("gx7.projects") ?? [];
  const project = all.find((p) => p.spaces.includes(space));
  if (!project) return VOICES[0];
  if (project.sound !== null && project.sound !== undefined) return project.sound;
  // A folder without a repo goes by its space: forget it when that closes.
  const kept = Object.fromEntries(Object.entries(shared(KEPT) ?? {}).filter(([key]) => !key.startsWith("p:") || all.some((p) => p.key === key)));
  if (kept[project.key]) return kept[project.key];
  // The voice the fewest other projects have.
  const uses = (voice) => Object.values(kept).filter((v) => v === voice).length;
  const voice = VOICES.reduce((best, v) => (uses(v) < uses(best) ? v : best));
  setShared(KEPT, { ...kept, [project.key]: voice });
  return voice;
}

export class Sounds {
  constructor() {
    this.seen = null; // terminal -> status, as last looked at
  }

  look() {
    const now = new Map(agents().map((agent) => [agent.address, agent.status]));
    const before = this.seen;
    this.seen = now;
    if (!before) return;
    const sounds = settings().sounds;
    if (sounds?.enabled === false || !sounds?.done?.endsWith(`${FOLDER}/silence.mp3`)) return;
    // A question matters more than an end: one sound a look.
    const news = agents().filter((agent) => before.has(agent.address) && before.get(agent.address) !== agent.status);
    const loud = news.find((agent) => agent.status === "blocked") ?? news.find((agent) => agent.status === "done");
    if (!loud) return;
    const voice = voiceOf(loud.space);
    if (voice) playSound(`${FOLDER}/${loud.status}-${voice}.mp3`); // 0 is muted
  }
}
