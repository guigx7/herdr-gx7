#!/usr/bin/env python3
"""Make GX7's sounds: six voices, each with a "done" and a "blocked".

    python3 make.py        # needs ffmpeg

"done" goes up and rests; "blocked" asks twice and stays open. The voices differ
in timbre and in key, so a project is told by ear. silence.mp3 takes the place
of Herdr's own two sounds in settings.json.
"""
import array, math, subprocess
from pathlib import Path

RATE = 44100
HERE = Path(__file__).resolve().parent

# Each voice: partials as (ratio, level, decay in seconds), and its key note.
VOICES = {
    1: ("bell", 523.25, [(1, 1, .55), (2.76, .35, .22), (5.4, .12, .09)]),
    2: ("marimba", 392.00, [(1, 1, .28), (3.93, .32, .07), (9.2, .08, .03)]),
    3: ("glass", 659.25, [(1, 1, .60), (2, .18, .40), (3.01, .22, .25), (4.2, .06, .12)]),
    4: ("reed", 293.66, [(1, 1, .32), (2, .5, .26), (3, .34, .2), (4, .16, .14), (5, .1, .1)]),
    5: ("drop", 466.16, [(1, 1, .20), (1.5, .3, .14), (2.02, .22, .1)]),
    6: ("deep", 196.00, [(1, 1, .50), (2, .6, .34), (3, .25, .2), (6.1, .08, .06)]),
}
# (semitones, start in seconds, level)
DONE = [(0, 0, .8), (4, .09, .85), (7, .18, 1)]
BLOCKED = [(7, 0, 1), (5, .13, .8), (7, .42, 1), (5, .55, .8)]


def note(out, freq, start, level, partials):
    first = int(start * RATE)
    for i in range(int(.9 * RATE)):
        if first + i >= len(out):
            break
        t = i / RATE
        attack = min(1, t / .004)
        out[first + i] += level * attack * sum(a * math.exp(-t / d) * math.sin(2 * math.pi * freq * r * t) for r, a, d in partials)


def save(name, samples):
    peak = max(1e-9, max(abs(v) for v in samples))
    fade = int(.05 * RATE)
    data = array.array("h", (int(v / peak * .5 * 32767 * min(1, (len(samples) - i) / fade)) for i, v in enumerate(samples)))
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "s16le", "-ar", str(RATE), "-ac", "1", "-i", "-",
                    "-codec:a", "libmp3lame", "-q:a", "4", str(HERE / name)], input=data.tobytes(), check=True)


for number, (_name, key, partials) in VOICES.items():
    for kind, tune, seconds in (("done", DONE, .95), ("blocked", BLOCKED, 1.25)):
        out = [0.0] * int(seconds * RATE)
        for semitones, start, level in tune:
            note(out, key * 2 ** (semitones / 12), start, level, partials)
        save(f"{kind}-{number}.mp3", out)
save("silence.mp3", [0.0] * int(.1 * RATE))
