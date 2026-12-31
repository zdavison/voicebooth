#!/usr/bin/env python3
"""Read the zip that voicebooth exports and join the chosen takes.

    import_takes.py takes.zip OUT_DIR [--allow-missing] [--no-trim] [--raw]

Writes to OUT_DIR:
    voice.wav      one 48 kHz mono 24-bit file, in the time of the new film. With the voice effects if they
                   were on in the page; --raw takes the voice as it was recorded. Both have the same length and timing.
    script.txt     the final text, a blank line between blocks
    script.json    {"say": ["phrase | phrase | ...", ...], "stress": [[2], ...]}, one entry per block; stress: word numbers from 0
    script-marked.txt   the same text with the stressed words as _word_; build_project.py reads it
    timings.json   rough times in voice.wav: words, captions (phrases), thoughts (blocks), end
Python standard library only.
"""
import argparse, io, json, re, sys, wave, zipfile
from pathlib import Path

RATE, WIDTH = 48000, 3
PAD_IN, PAD_OUT, FADE = 0.15, 0.25, 0.01   # quiet kept around the speech, and the fade at each cut


def fail(msg):
    sys.exit("import_takes: " + msg)


def read_wav(z, name):
    if name not in z.namelist():
        fail(f"{name} is missing from the zip")
    with wave.open(io.BytesIO(z.read(name))) as w:
        if (w.getframerate(), w.getnchannels(), w.getsampwidth()) != (RATE, 1, WIDTH):
            fail(f"{name} is not 48 kHz mono 24-bit")
        return w.readframes(w.getnframes())


def fade(pcm):
    """Short fade at both ends, so that a cut does not click."""
    data, n = bytearray(pcm), min(int(FADE * RATE), len(pcm) // WIDTH // 2)
    for i in range(n):
        for at in (i, len(data) // WIDTH - 1 - i):
            p = at * WIDTH
            v = int(int.from_bytes(data[p:p + 3], "little", signed=True) * i / n)
            data[p:p + 3] = v.to_bytes(3, "little", signed=True)
    return bytes(data)


def mark(text, stress):
    """Neighbours share one pair of marks, punctuation at the ends stays outside."""
    words, out = text.split(), []
    on = lambda i: 0 <= i < len(words) and i in stress and re.search(r"[^\W_]", words[i])
    for i, w in enumerate(words):
        if on(i):
            a, mid, z = re.fullmatch(r"([\W_]*)(.*?)([\W_]*)", w).groups()
            w = a + ("" if on(i - 1) else "_") + mid + ("" if on(i + 1) else "_") + z
        out.append(w)
    return " ".join(out)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("zip"); ap.add_argument("out")
    ap.add_argument("--allow-missing", action="store_true", help="leave silence for blocks without a take")
    ap.add_argument("--no-trim", action="store_true", help="keep each take whole, with all its quiet")
    ap.add_argument("--raw", action="store_true", help="the voice as it was recorded, without the effects of the page")
    a = ap.parse_args()
    z = zipfile.ZipFile(a.zip)
    if "voicebooth.json" not in z.namelist():
        fail("this zip has no voicebooth.json, so it was not made by voicebooth")
    d = json.loads(z.read("voicebooth.json"))
    if d.get("format") != "voicebooth-takes" or d.get("version") != 1:
        fail("unknown version of the zip format")
    missing = [b["number"] for b in d["blocks"] if not b["take"]]
    if missing and not a.allow_missing:
        fail(f"no take for block {', '.join(map(str, missing))}. Record it, or use --allow-missing.")

    taken = [b["take"] for b in d["blocks"] if b["take"]]
    effects = not a.raw and bool(taken) and all(t.get("processed") for t in taken)      # all parts or none, so that they match
    silence = lambda n: bytes(max(0, n) * WIDTH)
    pcm, words, captions, thoughts, notes = bytearray(), [], [], [], []
    pos = lambda: len(pcm) // WIDTH
    blocks = d["blocks"]
    speech_end = 0                                              # sample where the last block's speech ended
    for i, b in enumerate(blocks):
        gap = b["gap_before"]
        begin = speech_end + round(gap * RATE)                  # sample where this block's speech begins
        after = blocks[i + 1]["gap_before"] if i + 1 < len(blocks) else d["tail"]
        if b["take"]:
            raw = read_wav(z, b["take"]["processed" if effects else "file"])
            if effects and z.getinfo(b["take"]["processed"]).file_size != z.getinfo(b["take"]["file"]).file_size:
                fail(f"block {b['number']}: the voice with effects has another length than the raw one. Use --raw.")
            frames = len(raw) // WIDTH
            s, e = (0, frames) if a.no_trim else (round(x * RATE) for x in b["take"]["speech"])
            if e - frames <= RATE // 1000:                      # the times are rounded to 1 ms
                e = min(e, frames)
            if not 0 <= s < e <= frames:
                fail(f"block {b['number']}: the speech times do not fit the WAV")
            lead = 0 if a.no_trim else min(s, begin - pos(), round(min(PAD_IN, gap * 0.4) * RATE))
            tail = 0 if a.no_trim else min(frames - e, round(min(PAD_OUT, after * 0.6) * RATE))
            pcm += silence(begin - lead - pos()) + fade(raw[(s - lead) * WIDTH:(e + tail) * WIDTH])
            origin, speech_end = begin - s, begin + (e - s)
            if b["take"].get("problem"):
                notes.append(f"block {b['number']}: {b['take']['problem']}")
        else:
            n = round(b["planned"] * RATE)
            pcm += silence(begin + n - pos())
            origin, speech_end = begin, begin + n
        t = lambda x: round(origin / RATE + x, 2)
        words += [[t(s), t(e), w] for s, e, w in b["words"]]
        captions += [[t(p["start"]), p["text"]] for p in b["phrases"]]
        thoughts.append([round(begin / RATE, 2), round(speech_end / RATE, 2), b["text"]])
    pcm += silence(speech_end + round(d["tail"] * RATE) - pos())

    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    with wave.open(str(out / "voice.wav"), "wb") as w:
        w.setnchannels(1); w.setsampwidth(WIDTH); w.setframerate(RATE); w.writeframes(bytes(pcm))
    dump = lambda name, x: (out / name).write_text(json.dumps(x, ensure_ascii=False, indent=1) + "\n", "utf-8")
    (out / "script.txt").write_text("\n\n".join(b["text"] for b in blocks) + "\n", "utf-8")
    dump("script.json", {"say": [" | ".join(p["text"] for p in b["phrases"]) for b in blocks],
                         **({"stress": [b.get("stress", []) for b in blocks]} if any("stress" in b for b in blocks) else {})})
    if any(b.get("stress") for b in blocks):
        (out / "script-marked.txt").write_text("\n\n".join(mark(b["text"], b.get("stress", [])) for b in blocks) + "\n", "utf-8")
    dump("timings.json", {"from": Path(a.zip).name, "rough": True, "end": round(pos() / RATE, 2),
                          "thoughts": thoughts, "words": words, "captions": captions})

    print(f"{out / 'voice.wav'}: {pos() / RATE:.2f} s, {len(blocks) - len(missing)} of {len(blocks)} blocks recorded")
    fx = d.get("effects") or {}
    if effects:
        print(f"  voice with effects: de-ess {fx.get('deess')}, compress {fx.get('comp')}, tone {fx.get('tone')} (50 is the default). --raw gives the voice as recorded.")
    else:
        print("  raw voice" + (", as asked" if a.raw else ", the effects did not work in that browser" if fx.get("problem") else ", the effects were off" if fx else ""))
    for b in blocks:
        if b["take"]:
            made = b["take"].get("pieces")
            what = "takes " + " + ".join(str(p["take"]) for p in made) if made else f"take {b['take']['number']}"
            print(f"  block {b['number']}: {what}, {b['take']['spoken']:.2f} s spoken, "
                  f"{b['take']['spoken'] - b['planned']:+.2f} s against the plan" + (", TEXT CHANGED" if b["changed"] else ""))
    for n in notes:
        print("  check", n)
    # Words that are not those of the project file. Older zips have only the texts of the whole block.
    changed = [(b["number"], c) for b in blocks for c in b.get("changes", [])]
    changed += [(b["number"], {"original": b["original_text"], "text": b["text"], "recorded": True}) for b in blocks if b.get("changed") and "changes" not in b]
    if changed:
        print("Changed words. Check the facts in them:")
    for number, c in changed:
        where = f"block {number}" + (f", phrase {c['phrase']}" if "phrase" in c else "")
        print(f"  {where}: \"{c['original']}\" -> " + (f"\"{c['text']}\"" if c["text"] else "left out"))
        if not c["recorded"]:
            print("    NOT RECORDED" + (f": the voice says \"{c['heard']}\"" if c.get("heard") else ""))

    moved = [(b["number"], c) for b in blocks for c in b.get("emphasis_changes", [])]
    if moved:
        print("Changed emphasis, same words:")
    for number, c in moved:
        print(f"  block {number}, phrase {c['phrase']}: \"{c['original']}\" -> \"{c['text']}\"")


if __name__ == "__main__":
    main()
