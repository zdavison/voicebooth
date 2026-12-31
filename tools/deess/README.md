# De-esser

`airwindows/` holds DeEss by Chris Johnson, unchanged, from <https://github.com/airwindows/airwindows> (`plugins/LinuxVST/src/DeEss`, commit `2b01569fde968f0ff7cd6c8caa0cbb5bea7eff89`), under the MIT licence in that folder.

`audioeffectx.h` stands in for the VST 2 header with the few names the code uses. `wrapper.cpp` lets the page call it. `build.sh` makes `app/deess.wasm`, which is in the repo, so nobody has to build it to use the page.
