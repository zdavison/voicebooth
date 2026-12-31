#!/usr/bin/env python3
"""Exact word times from a guide voice, with a free speech recogniser that runs on this computer.

    uv run --with faster-whisper time_voice.py guide.wav --script script.txt -o timings.json

(or: python3 -m venv v && v/bin/pip install faster-whisper && v/bin/python time_voice.py ...)
The first run downloads the model (about 500 MB for "small"). The sound is not sent anywhere.
The words it hears may differ from the script. build_project.py keeps the script and takes only the times.
"""
import argparse, json, subprocess
from pathlib import Path
from build_project import ffmpeg, unmark

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("sound", help="any sound or video file")
ap.add_argument("--script", help="helps with names")
ap.add_argument("--model", default="small", help="base, small, medium, or small.en for English only")
ap.add_argument("--language", help="for example en, de, fr; found by itself if left out")
ap.add_argument("-o", "--out", default="timings.json")
a = ap.parse_args()

import numpy
from faster_whisper import WhisperModel
# ffmpeg reads the sound, so any file works and the recogniser needs no reader of its own.
pcm = subprocess.run([ffmpeg(), "-v", "error", "-i", a.sound, "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], stdout=subprocess.PIPE, check=True).stdout
hint = " ".join(unmark(Path(a.script).read_text("utf-8-sig"))[0])[:600] if a.script else None
segments, info = WhisperModel(a.model, device="cpu", compute_type="int8").transcribe(
    numpy.frombuffer(pcm, numpy.float32), language=a.language, word_timestamps=True, initial_prompt=hint, condition_on_previous_text=False)
words = [[round(float(w.start), 3), round(float(w.end), 3), w.word.strip()] for s in segments for w in s.words if w.word.strip()]
Path(a.out).write_text(json.dumps({"words": words}, ensure_ascii=False, indent=0) + "\n", "utf-8")
print(f"{a.out}: {len(words)} words, {info.language}\n" + " ".join(w[2] for w in words))
