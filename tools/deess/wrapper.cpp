// Lets the page run the original Airwindows DeEss: one sound in `block`, changed in place, 4096 samples at a time.
#include "airwindows/DeEss.h"
#include <new>

enum { SIZE = 4096 };
static double block[SIZE], other[SIZE];
alignas(DeEss) static char room[sizeof(DeEss)];
static DeEss* deess = nullptr;

extern "C" {
__attribute__((export_name("block"))) double* get_block() { return block; }
__attribute__((export_name("start"))) void start(float rate, float intense, float most, float freq) {
	if (deess) deess->~DeEss();
	deess = new (room) DeEss(nullptr);
	deess->setSampleRate(rate);
	deess->setParameter(kParamA, intense);
	deess->setParameter(kParamB, most);
	deess->setParameter(kParamC, freq);
}
__attribute__((export_name("run"))) void run(int n) {
	double* to[2] = { block, other };                      // the second channel gets the same sound and is not used
	memcpy(other, block, n * sizeof(double));
	deess->processDoubleReplacing(to, to, n);
}
}
