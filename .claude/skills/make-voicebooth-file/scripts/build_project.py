#!/usr/bin/env python3
"""Build a voicebooth project file from a script and, if you have them, a video, a guide voice and timings.

    build_project.py input.json [-o out.voicebooth]
    build_project.py --script script.txt [--video film.mp4] [--timings t.json] [--sheet sheet.md]
                     [--guide voice.wav | --no-guide] [--title "My film"] [--wpm 150] [-o out.voicebooth]

input.json holds the same names (script, video, timings, starts, wpm, sheet, hints, say_as, guide, title,
id, out); paths in it are relative to the file itself. format.md, next to this folder, explains each one.
Without a video a plain one is drawn: block number and a bar. The new file is checked with check_project.py.
Needs Python 3.9 or later and ffmpeg (on PATH, in $FFMPEG, or from the imageio-ffmpeg package).
"""
import argparse, array, difflib, json, math, os, re, shutil, subprocess, sys, tempfile, zipfile, zlib
from pathlib import Path

LIMIT = 40_000_000      # largest project file, bytes
LEAD, GAP = 0.6, 0.55   # used only when there are no timings
WPM = 150               # natural reading speed, words a minute with the short pauses
UNIT = 0.053            # seconds for one letter at that speed, see weight()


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


def natural(words, wpm=WPM):
    """Seconds these words take at a natural speed. Counts letters, so it also holds for long words."""
    ws = [weight(w) for w in words]
    return (sum(a + b for a, b in ws) - ws[-1][1]) * UNIT * WPM / wpm


def timed_starts(blocks, starts, length, wpm):
    """Blocks at given places in the film: a start, or [start, end], in seconds for each."""
    if len(starts) != len(blocks):
        fail(f"starts: {len(starts)} entries, but the script has {len(blocks)} blocks")
    begin = [float(s[0] if isinstance(s, list) else s) for s in starts]
    out = []
    for i, (b, s) in enumerate(zip(blocks, starts)):
        room = (begin[i + 1] - 0.3 if i + 1 < len(blocks) else length - 0.3)
        end = float(s[1]) if isinstance(s, list) else min(begin[i] + natural(b, wpm), room)
        if end - begin[i] < 0.05 * len(b):
            fail(f"starts: no room for block {i + 1} between {begin[i]:g} s and {room + 0.3:g} s")
        out.append(spread(b, begin[i], end))
    return out


def fill_times(blocks, length, wpm):
    """Blocks shared out over the whole film, but never slower than natural: spare time becomes pauses."""
    return [spread(b, t[0][0], min(t[-1][1], t[0][0] + natural(b, wpm))) for b, t in zip(blocks, rough_times(blocks, length))]


def next_times(blocks, wpm):
    """Blocks one after another at a natural speed. For a script without a film."""
    out, t = [], LEAD
    for b in blocks:
        out.append(spread(b, t, t + natural(b, wpm)))
        t = out[-1][-1][1] + GAP
    return out


def loudness(path):
    """Level of the sound in dB, one number for each 10 ms."""
    r = subprocess.run([ffmpeg(), "-v", "error", "-i", str(path), "-map", "0:a:0", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"], capture_output=True)
    if r.returncode or len(r.stdout) < 1600:
        fail(f"cannot read sound from {path}")
    pcm = array.array("h", r.stdout[:len(r.stdout) // 2 * 2])
    if sys.byteorder == "big":
        pcm.byteswap()
    return [10 * math.log10(sum(v * v for v in pcm[i:i + 80]) / 80 + 1) for i in range(0, len(pcm) - 79, 80)]


def speech_parts(path):
    """Stretches of speech between the pauses: [start, end] in seconds."""
    db = loudness(path)
    order = sorted(db)
    loud, floor = order[int(len(order) * 0.95)], order[int(len(order) * 0.05)]
    if loud < 20:
        fail(f"{path} is silent")
    level, parts = max(loud - 32, floor + (loud - floor) * 0.25), []
    for i, v in enumerate(db):
        if v >= level:
            if parts and i * 0.01 - parts[-1][1] < 0.12:
                parts[-1][1] = (i + 1) * 0.01
            else:
                parts.append([i * 0.01, (i + 1) * 0.01])
    return [p for p in parts if p[1] - p[0] >= 0.06]


def follow_voice(blocks, path):
    """Rough word times in a guide voice: its pauses are matched with the full stops and commas of the script."""
    parts = speech_parts(path)
    flat = [w for b in blocks for w in b]
    ends, k = {len(flat) - 1: 3}, 0                            # word number -> how sure a pause is after it
    for b in blocks:
        k += len(b)
        ends[k - 1] = 3
    for i, w in enumerate(flat):
        p = weight(w)[1]
        if p and i not in ends:
            ends[i] = 2 if p == 5 else 1
    marks = sorted(ends)
    gaps, spoken = [], 0.0                                      # speech time before each pause, and how long the pause is
    for a, b in zip(parts, parts[1:] + [None]):
        spoken += a[1] - a[0]
        gaps.append((spoken, b[0] - a[1] if b else 9))
    load, total = [0], 0
    for w in flat:
        total += weight(w)[0]
        load.append(total)
    rate = spoken / total
    skip = {1: 0.25, 2: 0.9, 3: 2.5}
    best = {(-1, -1): (0, None)}
    for g, (c, d) in enumerate(gaps):
        for m, i in enumerate(marks):
            if (g == len(gaps) - 1) != (m == len(marks) - 1):
                continue
            found = None
            for g0 in range(max(-1, g - 10), g):
                for m0 in range(max(-1, m - 10), m):
                    if (g0, m0) not in best:
                        continue
                    want = (load[i + 1] - load[marks[m0] + 1 if m0 >= 0 else 0]) * rate
                    have = c - (gaps[g0][0] if g0 >= 0 else 0)
                    cost = best[g0, m0][0] + ((have - want) / (0.25 + 0.2 * want)) ** 2
                    cost += sum(min(1.5, gaps[x][1] * 2) for x in range(g0 + 1, g)) + sum(skip[ends[marks[x]]] for x in range(m0 + 1, m))
                    if found is None or cost < found[0]:
                        found = (cost, (g0, m0))
            if found:
                best[g, m] = found
    at = (len(gaps) - 1, len(marks) - 1)
    if at not in best:                                          # far fewer pauses than sentences, or the other way round
        path_ = [(-1, -1), at]
    else:
        path_ = [at]
        while path_[0] != (-1, -1):
            path_.insert(0, best[path_[0]][1])
    def clock(x, late):
        """Speech time to time in the file. At a pause: its start, or its end when late."""
        for a, b in parts:
            d = b - a
            if x < d - 1e-6 or (x <= d + 1e-6 and not late):
                return a + max(0, x)
            x -= d
        return parts[-1][1]
    times = []
    for (g0, m0), (g, m) in zip(path_, path_[1:]):
        i, j = marks[m0] + 1 if m0 >= 0 else 0, marks[m] + 1
        c0, c1 = gaps[g0][0] if g0 >= 0 else 0, gaps[g][0]
        unit = (c1 - c0) / (load[j] - load[i])
        for n in range(i, j):
            times.append([clock(c0 + (load[n] - load[i]) * unit, True), clock(c0 + (load[n + 1] - load[i]) * unit, False)])
    out, k = [], 0
    for b in blocks:
        out.append([[*times[k + n], w] for n, w in enumerate(b)])
        k += len(b)
    return out


DIGITS = ["757557", "262227", "717447", "717117", "557111", "747117", "747757", "711222", "757757", "757117"]


def draw_plain(blocks, length, out):
    """A plain film for a script without one: the block number, and a bar that fills while the block is said."""
    W, H, FPS = 54, 96, 10
    back, dim, light, mark = (bytes(c) for c in ((18, 24, 32), (44, 56, 72), (238, 240, 236), (255, 206, 74)))
    p = subprocess.Popen([ffmpeg(), "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                          "-vf", "scale=540:960:flags=neighbor", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(out)], stdin=subprocess.PIPE)
    for f in range(math.ceil(length * FPS)):
        t = f / FPS
        i = max([n for n, b in enumerate(blocks) if b[0][0] - 0.6 <= t] or [0])
        a, b = blocks[i][0][0], blocks[i][-1][1]
        px = [back] * (W * H)
        text, size = str(i + 1), 6 if i < 99 else 4
        x0 = (W - (len(text) * 4 - 1) * size) // 2
        for n, d in enumerate(text):
            for y, bits in enumerate(DIGITS[int(d)]):
                for x in range(3):
                    if int(bits) >> (2 - x) & 1:
                        for yy in range(size):
                            at = (18 + y * size + yy) * W + x0 + (n * 4 + x) * size
                            px[at:at + size] = [light] * size
        full = round(42 * min(1, max(0, (t - a) / (b - a))))
        for y in range(70, 74):
            px[y * W + 6:y * W + 48] = [mark] * full + [dim] * (42 - full)
        p.stdin.write(b"".join(px))
    p.stdin.close()
    if p.wait():
        fail("ffmpeg could not draw the plain video")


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


MARK = re.compile(r"(?<![^\W_])(?<!_)_(?=[^\s_])([^_]*[^\s_])_(?!\w)")


def unmark(text):
    """A script may mark stressed words as _word_. Returns the words without the marks, and the numbers of the stressed ones."""
    text, plain, spans, at = " ".join(text.split()), "", [], 0
    for m in MARK.finditer(text):
        plain += text[at:m.start()]
        spans.append((len(plain), len(plain) + len(m[1])))
        plain += m[1]
        at = m.end()
    plain += text[at:]
    stress = [i for i, w in enumerate(re.finditer(r"\S+", plain))
              if any(re.search(r"[^\W_]", plain[max(a, w.start()):max(a, min(z, w.end()))]) for a, z in spans)]
    return plain.split(), stress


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
        if op in ("delete", "insert"):
            print(f"Sheet and script differ at: '{' '.join(said[i:j] or words[p:q])}'. The script counts.")
        if op == "replace":
            print(f"The sheet says '{' '.join(said[i:j])}' for '{' '.join(words[p:q])}'. This is shown as its spoken form.")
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
    if not script:
        fail("a script is needed")
    read = [unmark(b) for b in re.split(r"\n\s*\n", script.read_text("utf-8-sig").replace("\r", "")) if b.strip()]
    texts, marked = [" ".join(w) for w, _ in read], [s for _, s in read]
    if not texts:
        fail("the script is empty")
    blocks = [t.split() for t in texts]
    guide, timings, starts, wpm = path("guide"), path("timings"), cfg.get("starts"), float(cfg.get("wpm") or WPM)
    if starts and timings:
        fail("give timings or starts, not both")
    length, has_audio = video_info(video) if video else (None, False)
    has_guide = bool(guide) or (has_audio and cfg.get("guide") is not False)

    if timings:
        placed, how = place(blocks, *read_timings(timings)), "given"
    elif starts:
        placed = [(w, None) for w in timed_starts(blocks, starts, length or math.inf, wpm)]
        how = f"estimated, block starts given, words at {wpm:g} a minute or faster where the room is short"
    elif guide:
        placed, how = [(w, None) for w in follow_voice(blocks, guide)], "estimated from the pauses of the guide voice"
    elif video:
        placed = [(w, None) for w in fill_times(blocks, length, wpm)]
        how = "estimated from the text length, spread over the video"
    else:
        placed, how = [(w, None) for w in next_times(blocks, wpm)], f"estimated from the text length, {wpm:g} words a minute"
    end = placed[-1][0][-1][1]
    if video and end > length + 0.05:
        fail(f"the words end at {end:.1f} s, but the video ends at {length:.1f} s. Make the video longer or the words faster.")
    if not video:
        length = end + LEAD
        if guide:
            length = max(length, len(loudness(guide)) / 100)

    rows, names = read_sheet(path("sheet")) if cfg.get("sheet") else ([], {})
    hints = cfg.get("hints") or [r[1] for r in rows]
    for what, n in (("sheet", len(rows)), ("hints", len(hints))):
        if n and n != len(blocks):
            fail(f"{what}: {n} rows, but the script has {len(blocks)} blocks (blank lines split blocks)")
    names.update(cfg.get("say_as") or {})

    result = []
    for i, (words, phrases) in enumerate(placed):
        breaths, stress, say = apply_sheet(rows[i][0], blocks[i]) if rows else ([], [], [])
        stress = marked[i] or stress                             # _word_ in the script counts more than the sheet
        say += [[k, v] for k, v in names.items() if re.search(r"(?<!\w)" + re.escape(k) + r"(?!\w)", texts[i], re.I)]
        result.append({"text": texts[i], "hint": hints[i] if hints else "", "say": say,
                       "words": [[round(s, 3), round(e, 3), w] for s, e, w in words],
                       "phrases": phrases or guess_phrases(blocks[i]), "breaths": breaths, "stress": stress})

    title = cfg.get("title") or script.parent.name
    slug = re.sub(r"[^a-z0-9]+", "-", (cfg.get("id") or title).lower()).strip("-") or f"project-{zlib.crc32(title.encode()):08x}"
    out = Path(out or (base / Path(cfg["out"]).expanduser() if cfg.get("out") else base / f"{slug}.voicebooth"))
    out.parent.mkdir(parents=True, exist_ok=True)
    project = {"format": "voicebooth-project", "version": 1, "id": slug, "title": title, "video": "video.mp4",
               "guide": has_guide, "length": round(length, 3), "timed": bool(timings), "blocks": result}
    if cfg.get("film_fixed"):
        project["film_fixed"] = True
    with tempfile.TemporaryDirectory() as tmp:
        mp4, part = Path(tmp) / "video.mp4", out.with_name(out.name + ".part")
        if not video:
            video = Path(tmp) / "plain.mp4"
            draw_plain([w for w, _ in placed], length, video)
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
    print(f"{out}\n{len(result)} blocks, {sum(map(len, blocks))} words, {length:.1f} s, {max(0.1, out.stat().st_size / 1e6):.1f} MB, "
          f"guide voice: {'yes' if has_guide else 'no'}\nvideo: {'given' if cfg.get('video') else 'none given, a plain one was made'}\ntimes: {how}")
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("input", nargs="?", help="input.json")
    for k in ("script", "video", "timings", "sheet", "guide", "title", "id"):
        ap.add_argument("--" + k)
    ap.add_argument("--wpm", type=float, help=f"words a minute where times are estimated, default {WPM}")
    ap.add_argument("--no-guide", action="store_true", help="leave out the sound of the video")
    ap.add_argument("--film-fixed", action="store_true", help="the film is finished: the voice must fit its length")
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
    if a.film_fixed:
        cfg["film_fixed"] = True
    if a.wpm:
        cfg["wpm"] = a.wpm
    out = build(cfg, base, a.out)
    print()
    import check_project
    sys.exit(check_project.report(out, base / Path(cfg["script"]).expanduser()))


if __name__ == "__main__":
    main()
