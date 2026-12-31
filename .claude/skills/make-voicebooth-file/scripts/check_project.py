#!/usr/bin/env python3
"""Check a voicebooth project file before it goes to the phone.

    check_project.py film.voicebooth [--script script.txt]

With --script (plain text, only the spoken words) every word of it must be in the file, in the same order.
PROBLEM: do not hand the file over. Note: look at it and decide. The exit code is 1 if there is a problem.
Needs Python 3.9 or later and ffmpeg, like build_project.py.
"""
import argparse, difflib, json, re, subprocess, sys, tempfile, zipfile
from pathlib import Path
from build_project import LIMIT, ffmpeg, natural, norm, unmark


def is_time(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and x == x


def check_blocks(p, bad, note):
    """The words and their times. Returns one line for each block."""
    lines, before, length = [], 0, p["length"]
    for n, b in enumerate(p["blocks"], 1):
        at = f"block {n}: "
        text, words = b.get("text"), b.get("words")
        if not isinstance(text, str) or not text.strip() or not isinstance(words, list) or not words:
            bad(at + "text or words are missing"); continue
        if not all(isinstance(w, list) and len(w) == 3 and is_time(w[0]) and is_time(w[1]) and isinstance(w[2], str) for w in words):
            bad(at + "each word must be [start, end, \"word\"]"); continue
        if [w[2] for w in words] != text.split() or text != " ".join(text.split()):
            bad(at + "text must be the words joined with single spaces")
        if re.search("[\ufeff\u200b\u2060]", text):
            bad(at + "there is an invisible character in the text")
        count = len(words)
        for i, (s, e, w) in enumerate(words):
            if e <= s:
                bad(at + f"'{w}' ends at {e} before it starts at {s}")
            if s < before - 0.02:
                bad(at + f"'{w}' starts at {s}, but the word before ends at {before}")
            before = max(before, e)
            if not norm(w):
                note(at + f"'{w}' stands alone and counts as a word. Join it to a word if the person agrees.")
        if before > length + 0.05:
            bad(at + f"the words run to {before} s, but the video ends at {length} s")
        ph = b.get("phrases")
        if not ph or ph[0] != 0 or ph != sorted(set(ph)) or not all(isinstance(x, int) and 0 <= x < count for x in ph):
            bad(at + "phrases must be rising word numbers that start with 0")
        else:
            longest = max(y - x for x, y in zip(ph, ph[1:] + [count]))
            if longest > 12:
                note(at + f"one caption phrase has {longest} words")
        for k in ("breaths", "stress"):
            if not all(isinstance(x, int) and 0 <= x < count for x in b.get(k, [])):
                bad(at + f"{k} must be word numbers from 0 to {count - 1}")
        for s in b.get("say", []):
            if not (isinstance(s, list) and len(s) == 2 and all(isinstance(x, str) for x in s)):
                bad(at + "say must be pairs of text"); break
            if s[0].lower() not in text.lower():
                note(at + f"the pronunciation of '{s[0]}' is not shown, the words are not in the block")
        if not isinstance(b.get("hint", ""), str):
            bad(at + "hint must be text")
        elif not b.get("hint"):
            note(at + "no direction note")
        start, end = words[0][0], words[-1][1]
        long = end - start
        pace = natural([w[2] for w in words]) / long if long > 0 else 99
        if long > 12 or count > 35:
            note(at + f"{long:.1f} s and {count} words is long for one take. Split it at a full stop.")
        if pace > 1.5:
            note(at + f"{pace:.1f} times natural speed. " + ("Too fast to say." if pace > 1.9 else "Fast."))
        elif pace < 0.6:
            note(at + f"only {pace:.1f} times natural speed, very slow")
        lines.append(f"{n:3} {start:7.2f} to {end:6.2f} s {count:4} words  speed {pace:.2f}  {' '.join(text.split()[:7])}")
    return lines


def check_video(path, p, bad, note):
    def run(*args):
        return subprocess.run([ffmpeg(), "-hide_banner", *args], capture_output=True, text=True).stderr
    info = run("-i", str(path))
    v, d = re.search(r"Stream .*Video: (\w+)[^\n]*", info), re.search(r"Duration: (\d+):(\d+):([\d.]+)", info)
    if not v or not d:
        return bad("the video cannot be read")
    size = re.search(r" (\d{2,5})x(\d{2,5})", v[0])
    w, h = int(size[1]), int(size[2])
    length = int(d[1]) * 3600 + int(d[2]) * 60 + float(d[3])
    if v[1] != "h264" or "yuv420p" not in v[0] or "yuv420p10" in v[0]:
        bad("the video must be H.264 with 8-bit 4:2:0 colour (yuv420p). Other kinds do not play on every phone.")
    if min(w, h) > 1080:
        bad(f"the video is {w}x{h}, too large for a phone. 540 on the short side is enough.")
    elif min(w, h) > 720:
        note(f"the video is {w}x{h}. 540 on the short side is enough.")
    if abs(length - p["length"]) > 0.3:
        bad(f"length is {p['length']} s in project.json, but the video is {length} s")
    broken = run("-v", "error", "-xerror", "-i", str(path), "-f", "null", "-").strip()
    if broken:
        bad("the video does not play to its end: " + broken[:200])
    keys = re.findall(r"frame=\s*(\d+)", run("-skip_frame", "nokey", "-i", str(path), "-map", "0:v:0", "-fps_mode", "passthrough", "-f", "null", "-"))
    if keys and length / max(1, int(keys[-1])) > 2:
        note("few key frames: jumping to a block will be slow. Use -g 12.")
    sound = re.search(r"Stream .*Audio: (\w+)", info)
    if p.get("guide"):
        if not sound:
            bad("guide is true, but the video has no sound")
        else:
            if sound[1] != "aac":
                bad("the sound must be AAC")
            loud = re.search(r"max_volume: (-?[\d.]+|-inf)", run("-i", str(path), "-vn", "-af", "volumedetect", "-f", "null", "-"))
            if not loud or loud[1] == "-inf" or float(loud[1]) < -50:
                bad("the guide voice is silent")
    return f"video {w}x{h}, {length:.1f} s, guide voice: {'yes' if p.get('guide') else 'no'}"


def check(path, script=None):
    """Returns (problems, notes, lines to show)."""
    problems, notes, lines = [], [], []
    bad, note = problems.append, notes.append
    size = Path(path).stat().st_size
    if size > LIMIT:
        bad(f"{size / 1e6:.0f} MB. The limit is {LIMIT / 1e6:.0f} MB, for the memory of a phone.")
    try:
        z = zipfile.ZipFile(path)
        broken = z.testzip()
        p = json.loads(z.read("project.json").decode("utf-8"))
    except (zipfile.BadZipFile, KeyError, ValueError) as e:
        return [f"not a voicebooth project file: {e}"], notes, lines
    if broken:
        bad(f"{broken} is damaged in the zip")
    if not isinstance(p, dict) or p.get("format") != "voicebooth-project" or p.get("version") != 1:
        return ['project.json needs "format": "voicebooth-project" and "version": 1'], notes, lines
    if any(i.compress_type not in (0, 8) for i in z.infolist()):
        bad("the zip may only use stored or deflated entries")
    if not isinstance(p.get("film_fixed", False), bool):
        bad("film_fixed must be true or false")
    for k in ("id", "title", "video"):
        if not isinstance(p.get(k), str) or not p[k].strip():
            bad(f"{k} is missing")
    if not is_time(p.get("length")) or not isinstance(p.get("blocks"), list) or not p["blocks"]:
        return problems + ["length or blocks are missing"], notes, lines
    if Path(path).suffix != ".voicebooth":
        note("the file name should end in .voicebooth")
    lines += check_blocks(p, bad, note)
    if script:
        want = [w for b in re.split(r"\n\s*\n", Path(script).read_text("utf-8-sig").replace("\r", "")) for w in unmark(b)[0]]
        have = [w for b in p["blocks"] for w in str(b.get("text", "")).split()]
        for op, i, j, a, b in difflib.SequenceMatcher(None, want, have, autojunk=False).get_opcodes():
            if op != "equal":
                bad(f"words differ from the script: '{' '.join(want[i:j])}' became '{' '.join(have[a:b])}'")
        if want == have:
            lines.append(f"all {len(want)} words of the script are there, in order")
    if p.get("video") in z.namelist():
        with tempfile.TemporaryDirectory() as tmp:
            f = Path(tmp) / "video.mp4"
            f.write_bytes(z.read(p["video"]))
            lines.append(check_video(f, p, bad, note) or "")
    else:
        bad("the video is not in the zip")
    return problems, notes, lines


def report(path, script=None):
    problems, notes, lines = check(path, script)
    print("\n".join(["Check of " + Path(path).name, *lines]))
    for x in notes:
        print("  Note:", x)
    for x in problems:
        print("  PROBLEM:", x)
    print("Not ready." if problems else f"OK, {max(0.1, Path(path).stat().st_size / 1e6):.1f} MB, ready to record.")
    return 1 if problems else 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("file")
    ap.add_argument("--script", help="the original words, to compare")
    a = ap.parse_args()
    sys.exit(report(a.file, a.script))
