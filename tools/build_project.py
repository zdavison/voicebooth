#!/usr/bin/env python3
"""Build a voicebooth project file from a video, a script and (if you have them) timings.

    build_project.py input.json [-o out.voicebooth]
    build_project.py --video film.mp4 --script script.txt [--timings t.json] [--sheet sheet.md]
                     [--guide voice.wav | --no-guide] [--title "My film"] [-o out.voicebooth]

input.json holds the same names (video, script, timings, sheet, guide, title, id, hints, out);
paths in it are relative to the file itself. See README.md for every format.
Needs Python 3.9 or later and ffmpeg (on PATH, in $FFMPEG, or from the imageio-ffmpeg package).
"""
import argparse, difflib, json, os, re, shutil, subprocess, sys, tempfile, zipfile
from pathlib import Path

LIMIT = 40_000_000      # largest project file, bytes
LEAD, GAP = 0.6, 0.55   # used only when there are no timings


def fail(msg):
    sys.exit("build_project: " + msg)


def ffmpeg():
    exe = os.environ.get("FFMPEG") or shutil.which("ffmpeg")
    if not exe:
        try:
            import imageio_ffmpeg
            exe = imageio_ffmpeg.get_ffmpeg_exe()
        except ImportError:
            fail("ffmpeg not found. Install it, or set FFMPEG to its path.")
    return exe


def video_info(path):
    err = subprocess.run([ffmpeg(), "-hide_banner", "-i", str(path)], capture_output=True, text=True).stderr
    d = re.search(r"Duration: (\d+):(\d+):([\d.]+)", err)
    if not d or "Video:" not in err:
        fail(f"cannot read a video from {path}")
    return int(d[1]) * 3600 + int(d[2]) * 60 + float(d[3]), "Audio:" in err


def norm(w):
    return re.sub(r"[^\w']", "", w.lower().replace("\u2019", "'"))


def weight(w):
    """How long a word takes to say, roughly, with the pause after it."""
    pause = 5 if re.search(r"[.!?:][\"'\u201d\u2019)]*$", w) else 3 if re.search(r"[,;][\"'\u201d\u2019)]*$", w) else 0
    return len(norm(w)) + 2, pause


def spread(words, start, end):
    """Place words between two times by their length."""
    ws = [weight(w) for w in words]
    ws[-1] = (ws[-1][0], 0)
    unit = (end - start) / sum(a + b for a, b in ws)
    out, t = [], start
    for w, (a, b) in zip(words, ws):
        out.append([t, t + a * unit, w])
        t += (a + b) * unit
    return out


def rough_times(blocks, length):
    speech = length - 2 * LEAD - GAP * (len(blocks) - 1)
    if speech < 1:
        fail("the video is too short for this script")
    total = sum(sum(map(sum, map(weight, b))) for b in blocks)
    out, t = [], LEAD
    for b in blocks:
        d = speech * sum(map(sum, map(weight, b))) / total
        out.append(spread(b, t, t + d))
        t += d + GAP
    return out


def read_timings(path):
    """Returns (words as [start, end, word], phrase start indices or None)."""
    raw = Path(path).read_text("utf-8-sig")
    if Path(path).suffix.lower() in (".srt", ".vtt"):
        words, starts = [], []
        clock = r"(?:(\d+):)?(\d+):(\d+)[,.](\d+)"
        def sec(g):
            return int(g[0] or 0) * 3600 + int(g[1]) * 60 + int(g[2]) + float("0." + g[3])
        for part in re.split(r"\n\s*\n", raw.replace("\r", "")):
            m = re.search(clock + r"\s*-->\s*" + clock + r"[^\n]*\n(.+)", part, re.S)
            if m:
                g, text = m.groups(), re.sub(r"<[^>]+>", "", m[9]).split()
                if text:
                    starts.append(len(words))
                    words += spread(text, sec(g[:4]), sec(g[4:8]))
        return words, starts
    data = json.loads(raw)
    words = [[float(s), float(e), str(w)] for s, e, w in data["words"]]
    # Recognisers often start a word before the last one ends. The end is the better number.
    for a, b in zip(words, words[1:]):
        if b[0] < a[1] < b[1] - 0.03:
            b[0] = a[1]
        elif b[0] < a[1]:
            a[1] = b[0]
    phrases = data.get("phrases") or [" ".join(map(str, c[1:])) for c in data.get("captions", [])]
    starts, k = [], 0
    for p in phrases:
        starts.append(k)
        k += len(p.split())
    if phrases and k != len(words):
        fail(f"{path}: the phrases have {k} words but the word list has {len(words)}")
    return words, starts or None


def place(blocks, words, starts):
    """Give each script word a time, also where script and timings differ a little."""
    flat = [w for b in blocks for w in b]
    a, b = [norm(w) for w in flat], [norm(w[2]) for w in words]
    times, back, diff = [None] * len(flat), {}, []
    for op, i, j, p, q in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if op == "equal":
            for n in range(j - i):
                times[i + n] = words[p + n][:2]
                back[p + n] = i + n
        else:
            diff.append(f"'{' '.join(flat[i:j])}' / '{' '.join(w[2] for w in words[p:q])}'")
            if j > i:
                s = words[p][0] if q > p else (words[p - 1][1] if p else 0)
                e = words[q - 1][1] if q > p else (words[p][0] if p < len(words) else s + 0.3 * (j - i))
                for n, x in enumerate(spread(flat[i:j], s, max(e, s + 0.05 * (j - i)))):
                    times[i + n] = x[:2]
            for n in range(p, q):
                back[n] = i
    if diff:
        print("Script and timings differ, times there are rough:", "; ".join(diff[:8]))
    if len(diff) > len(flat) / 5:
        fail("the script and the timings do not belong together")
    out, k = [], 0
    marks = {back[s] for s in starts if s in back} if starts else None
    for b_ in blocks:
        n = len(b_)
        out.append(([[*times[k + i], w] for i, w in enumerate(b_)],
                    None if marks is None else sorted({0} | {m - k for m in marks if k < m < k + n})))
        k += n
    return out


def guess_phrases(words):
    """Phrase starts from punctuation, long ones split in two."""
    cuts, start = [0], 0
    for i, w in enumerate(words):
        if i + 1 < len(words) and re.search(r"[,.;:!?][\"'\u201d\u2019)]*$", w):
            cuts.append(i + 1)
    out = []
    for a, b in zip(cuts, cuts[1:] + [len(words)]):
        parts = -(-(b - a) // 9)
        out += [a + round((b - a) * n / parts) for n in range(parts)]
    return sorted(set(out))


def read_sheet(path):
    """Reading sheet: table rows | number | what to say | how it should feel |, and name notes."""
    text = Path(path).read_text("utf-8")
    rows = [r.groups() for r in re.finditer(r"^\|\s*\d+\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*$", text, re.M)]
    names = {}
    part = re.search(r"^\**Names and words\**\s*\n((?:\s*[-*] .*\n?)+)", text, re.M)
    if part:
        for m in re.finditer(r"(?:^\s*[-*] |\. )([^:.\n]+): ([^.\n]+)", part[1], re.M):
            names[m[1].strip()] = m[2].strip()
    return rows, names


def apply_sheet(row, words):
    """Breath marks, stressed words and spoken forms, moved onto the script's own words."""
    said, breaths, stress, bold = [], set(), set(), False
    for tok in re.findall(r"\*\*|/|[^\s*/]+", row):
        if tok == "**":
            bold = not bold
        elif tok == "/":
            breaths.add(len(said))
        elif norm(tok):
            if bold:
                stress.add(len(said))
            said.append(tok)
    where, say = {}, []
    a, b = [norm(w) for w in said], [norm(w) for w in words]
    for op, i, j, p, q in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        for n in range(i, j):
            where[n] = min(p + (n - i), max(p, q - 1))
        if op == "replace":
            say.append([" ".join(words[p:q]).strip(".,;:!?"), " ".join(said[i:j]).strip(".,;:!?")])
    return (sorted({where[i] for i in breaths if where.get(i)}), sorted({where[i] for i in stress}), say)


def encode(src, guide, has_guide, length, out, rate):
    cmd = [ffmpeg(), "-v", "error", "-y", "-i", str(src)]
    if guide:
        cmd += ["-i", str(guide)]
    cmd += ["-map", "0:v:0"]
    if has_guide:
        cmd += ["-map", "1:a:0" if guide else "0:a:0", "-af", "apad", "-ac", "1", "-ar", "48000", "-c:a", "aac", "-b:a", "96k"]
    else:
        cmd += ["-an"]
    # Short side 540, frequent key frames so that jumping to a block is quick.
    cmd += ["-t", f"{length:.3f}", "-vf", "scale='if(gt(iw,ih),-2,min(540,iw))':'if(gt(iw,ih),min(540,ih),-2)',scale=trunc(iw/2)*2:trunc(ih/2)*2",
            "-c:v", "libx264", "-preset", "medium", "-crf", "25", "-maxrate", str(rate), "-bufsize", str(rate * 2),
            "-pix_fmt", "yuv420p", "-g", "12", "-map_metadata", "-1", "-movflags", "+faststart", str(out)]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        fail("ffmpeg failed:\n" + r.stderr[-1500:])


def build(cfg, base, out=None):
    def path(key):
        v = cfg.get(key)
        if not v:
            return None
        p = (base / Path(v).expanduser()).resolve()
        if not p.exists():
            fail(f"{key}: {p} does not exist")
        return p
    video, script = path("video"), path("script")
    if not video or not script:
        fail("a video and a script are needed")
    texts = [" ".join(b.split()) for b in re.split(r"\n\s*\n", script.read_text("utf-8-sig").replace("\r", "")) if b.strip()]
    if not texts:
        fail("the script is empty")
    blocks = [t.split() for t in texts]
    length, has_audio = video_info(video)
    guide = path("guide")
    has_guide = bool(guide) or (has_audio and cfg.get("guide") is not False)

    timings = path("timings")
    if timings:
        placed = place(blocks, *read_timings(timings))
        if placed[-1][0][-1][1] > length + 0.5:
            fail("the timings run past the end of the video")
    else:
        placed = [(w, None) for w in rough_times(blocks, length)]

    rows, names = read_sheet(path("sheet")) if cfg.get("sheet") else ([], {})
    hints = cfg.get("hints") or [r[1] for r in rows]
    for what, n in (("sheet", len(rows)), ("hints", len(hints))):
        if n and n != len(blocks):
            fail(f"{what}: {n} rows, but the script has {len(blocks)} blocks (blank lines split blocks)")
    names.update(cfg.get("say_as") or {})

    result = []
    for i, (words, phrases) in enumerate(placed):
        breaths, stress, say = apply_sheet(rows[i][0], blocks[i]) if rows else ([], [], [])
        say += [[k, v] for k, v in names.items() if re.search(r"(?<!\w)" + re.escape(k) + r"(?!\w)", texts[i], re.I)]
        result.append({"text": texts[i], "hint": hints[i] if hints else "", "say": say,
                       "words": [[round(s, 3), round(e, 3), w] for s, e, w in words],
                       "phrases": phrases or guess_phrases(blocks[i]), "breaths": breaths, "stress": stress})

    title = cfg.get("title") or script.parent.name
    slug = re.sub(r"[^a-z0-9]+", "-", (cfg.get("id") or title).lower()).strip("-") or "project"
    out = Path(out or (base / Path(cfg["out"]).expanduser() if cfg.get("out") else base / f"{slug}.voicebooth"))
    out.parent.mkdir(parents=True, exist_ok=True)
    project = {"format": "voicebooth-project", "version": 1, "id": slug, "title": title, "video": "video.mp4",
               "guide": has_guide, "length": round(length, 3), "timed": bool(timings), "blocks": result}
    with tempfile.TemporaryDirectory() as tmp:
        mp4, part = Path(tmp) / "video.mp4", out.with_name(out.name + ".part")
        rate = min(2_500_000, int((LIMIT * 0.9 * 8) / length) - 100_000)
        while True:
            if rate < 100_000:
                fail("the video is too long to fit in 40 MB")
            encode(video, guide, has_guide, length, mp4, rate)
            with zipfile.ZipFile(part, "w", zipfile.ZIP_STORED) as z:
                z.writestr("project.json", json.dumps(project, ensure_ascii=False, indent=1))
                z.write(mp4, "video.mp4")
            if part.stat().st_size <= LIMIT:
                break
            rate = int(rate * 0.75)
        os.replace(part, out)
    print(f"{out}\n{len(result)} blocks, {sum(map(len, blocks))} words, {length:.1f} s, {out.stat().st_size / 1e6:.1f} MB, "
          f"guide voice: {'yes' if has_guide else 'no'}, timings: {'given' if timings else 'rough, from text length'}")
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("input", nargs="?", help="input.json")
    for k in ("video", "script", "timings", "sheet", "guide", "title", "id"):
        ap.add_argument("--" + k)
    ap.add_argument("--no-guide", action="store_true", help="leave out the sound of the video")
    ap.add_argument("-o", "--out")
    a = ap.parse_args()
    cfg, base = {}, Path.cwd()
    if a.input:
        cfg, base = json.loads(Path(a.input).read_text("utf-8")), Path(a.input).resolve().parent
    for k in ("video", "script", "timings", "sheet", "guide", "title", "id"):
        if getattr(a, k):
            v = getattr(a, k)
            cfg[k] = v if k in ("title", "id") else str(Path(v).expanduser().resolve())
    if a.no_guide:
        cfg["guide"] = False
    build(cfg, base, a.out)


if __name__ == "__main__":
    main()
