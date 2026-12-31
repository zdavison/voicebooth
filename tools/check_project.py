#!/usr/bin/env python3
"""Runs the program of the same name in .claude/skills/make-voicebooth-file/scripts, the only copy."""
import runpy, sys
from pathlib import Path

scripts = Path(__file__).resolve().parent.parent / ".claude/skills/make-voicebooth-file/scripts"
sys.path.insert(0, str(scripts))
runpy.run_path(str(scripts / Path(__file__).name), run_name="__main__")
