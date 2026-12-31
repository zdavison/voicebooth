#!/usr/bin/env python3
"""Make demo/demo.voicebooth: own shapes, own text, own tones. Python standard library and ffmpeg."""
import json, math, subprocess, sys, tempfile, wave
from array import array
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / ".claude/skills/make-voicebooth-file/scripts"))
import build_project as bp

W, H, FPS, SR = 270, 480, 24, 48000
TEXT = ["A paper boat sets off across the bath. It has no captain, only a crease.",
        "Halfway over it meets a sponge, which is very large and not in a hurry.",
        "So the boat waits, turns a little, and goes around. That is the whole story."]
HINTS = ["Plain, like the start of a real sea story. Do not wink at it.",
         "Slower. Give the sponge some respect.",
         "Lighter again. Let the last sentence simply stop."]
ROWS = ["A paper boat sets off across the **bath**. / It has no captain, only a **crease**.",
        "Halfway over it meets a **sponge**, / which is very large and not in a **hurry**.",
        "So the boat waits, / turns a little, / and goes **around**. / That is the whole story."]
LENGTH = 16.5


def frame(t):
    buf = bytearray()
    x = 40 + 190 * min(1, t / LENGTH) ** 0.9
    dip = 26 * math.exp(-((t - 12.2) / 1.3) ** 2)
    for y in range(H):
        wave_y = 300
        if y < wave_y - 6:
            k = y / wave_y
            row = bytearray(bytes((int(24 + 30 * k), int(34 + 44 * k), int(62 + 50 * k))) * W)
        else:
            row = bytearray()
            for px in range(W):
                top = wave_y + 4 * math.sin(px / 19 + t * 2) - 3
                if y < top:
                    row += bytes((54, 78, 112))
                else:
                    s = 12 if (y - top) < 3 else 0
                    d = (y - wave_y) / 180
                    row += bytes((int(40 - 22 * d) + s, int(120 - 70 * d) + s, int(140 - 60 * d) + s))
        yy = y - (298 + dip + 3 * math.sin(t * 2))              # boat: hull and sail
        if -2 <= yy <= 16:
            a, b = int(x - 30 + yy * 0.9), int(x + 30 - yy * 0.9)
            row[max(0, a) * 3:min(W, b) * 3] = bytes((244, 238, 222)) * max(0, min(W, b) - max(0, a))
        if -40 <= yy < -2:
            h = (yy + 40) / 38 * 17
            a, b = max(0, int(x - h)), min(W, int(x + h))
            row[a * 3:b * 3] = bytes((255, 250, 238)) * max(0, b - a)
        sy = y - 292                                            # sponge
        if 0 <= sy < 34 and t > 3.5:
            a = int(172 + 6 * abs(sy - 17) / 17)
            for px in range(a, 248 - (a - 172)):
                hole = (px * 7 + y * 13) % 41 < 5
                row[px * 3:px * 3 + 3] = bytes((196, 142, 52) if hole else (240, 190, 84))
        buf += row
    return bytes(buf)


def main():
    blocks = [t.split() for t in TEXT]
    bp.LEAD, bp.GAP = 0.9, 0.8
    timed = bp.rough_times(blocks, LENGTH)
    tone = array("h", bytes(2 * int(LENGTH * SR)))
    for b in timed:                                            # one soft tone for each word, falling towards the full stop
        for i, (s, e, w) in enumerate(b):
            f, n = 196 * 2 ** ((4 - 7 * i / len(b) + (i * 5) % 3) / 12), int((e - s) * SR * 0.9)
            for k in range(n):
                env = min(1, k / 480, (n - k) / 1900)
                v = sum(math.sin(2 * math.pi * f * h * k / SR) / h ** 1.6 for h in (1, 2, 3, 4))
                tone[int(s * SR) + k] = int(7000 * env * v)
    root = Path(__file__).resolve().parent.parent
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        with wave.open(str(tmp / "tones.wav"), "wb") as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(tone.tobytes())
        p = subprocess.Popen([bp.ffmpeg(), "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
                              "-i", "-", "-vf", "scale=540:-2:flags=lanczos", "-pix_fmt", "yuv420p", str(tmp / "demo.mp4")], stdin=subprocess.PIPE)
        for i in range(int(LENGTH * FPS)):
            p.stdin.write(frame(i / FPS))
        p.stdin.close()
        if p.wait():
            sys.exit("ffmpeg failed")
        (tmp / "script.txt").write_text("\n\n".join(TEXT))
        (tmp / "timings.json").write_text(json.dumps({"words": [w for b in timed for w in b]}))
        (tmp / "sheet.md").write_text("".join(f"| {i + 1} | {r} | {h} |\n" for i, (r, h) in enumerate(zip(ROWS, HINTS))))
        bp.build({"video": "demo.mp4", "script": "script.txt", "timings": "timings.json", "sheet": "sheet.md",
                  "guide": "tones.wav", "title": "Paper boat", "id": "demo"}, tmp, root / "demo" / "demo.voicebooth")


if __name__ == "__main__":
    main()
