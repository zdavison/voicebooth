#!/bin/sh
# Makes app/deess.wasm. Only needed after a change in this folder: the built file is in the repo.
# Compiler: Zig (https://ziglang.org), for example `pip install ziglang`, then ZIG="python3 -m ziglang" ./build.sh
set -e
cd "$(dirname "$0")"
${ZIG:-zig} c++ -target wasm32-wasi -mexec-model=reactor -Os -flto -fno-exceptions -fno-rtti -fno-sanitize=undefined -fwrapv -w \
  -I. wrapper.cpp airwindows/DeEss.cpp airwindows/DeEssProc.cpp -Wl,--strip-all -Wl,--gc-sections -o ../../app/deess.wasm
ls -l ../../app/deess.wasm
