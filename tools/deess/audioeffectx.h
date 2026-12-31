// The few things the Airwindows code expects from the VST 2 kit, written from what the code uses. Nothing of the kit itself is here.
#ifndef __audioeffect__
#define __audioeffect__
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <set>
#include <string>

typedef int32_t VstInt32;
typedef void* audioMasterCallback;
enum { kVstMaxProgNameLen = 24, kVstMaxParamStrLen = 8, kVstMaxVendorStrLen = 64, kVstMaxProductStrLen = 64 };
enum VstPlugCategory { kPlugCategEffect = 1 };
inline char* vst_strncpy(char* to, const char* from, size_t n) { strncpy(to, from, n); to[n] = 0; return to; }

class AudioEffect { public: virtual ~AudioEffect() {} };
class AudioEffectX : public AudioEffect {
public:
	AudioEffectX(audioMasterCallback, VstInt32, VstInt32) {}
	float getSampleRate() { return rate; }
	void setSampleRate(float r) { rate = r; }
protected:
	void setNumInputs(VstInt32) {}
	void setNumOutputs(VstInt32) {}
	void setUniqueID(VstInt32) {}
	void canProcessReplacing() {}
	void canDoubleReplacing() {}
	void programsAreChunks(bool) {}
	void float2string(float, char* text, VstInt32) { text[0] = 0; }
	float rate = 48000;
};

// The code has one `throw;` for a wrong parameter number. Without exceptions the program is a tenth of the size, so it stops there instead.
#define throw __builtin_trap()
#endif
