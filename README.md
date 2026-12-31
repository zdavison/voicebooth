# voicebooth

Record a voiceover in time with a film, one block of the script at a time: <https://zdavison.github.io/voicebooth/>

Made for the phone, works on a computer. Open a project file, press the red button, read. The words light up in time with the film. Keep as many takes as you like, then send one zip. Everything stays in the browser: no upload, no account, no analytics, no requests to other sites.

## Record

Use Safari on an iPhone or Chrome on Android.

1. Save the `.voicebooth` file on the phone. Open the page in Safari or Chrome itself, not inside a mail or chat app, and tap **Open voicebooth file**.
2. Tap the red button. The phone asks for the microphone the first time. It says **Speak** and waits: the film and the words start when you start. Tap again to stop. The time at the top shows how long you speak and how long the plan is. The plan is a guide, not a limit.
3. The triangle plays the take. The red button records another one. The triangle with a bar goes to the next part.
4. **Finish** plays the whole film with your takes. The arrow out of a box sends them: it opens the share sheet. If the phone cannot share a zip, it is saved in Downloads.

The words run down the screen in time, and the wave of your voice is drawn beside them while you speak. Three buttons change the view, also while you record:

- **Text** (a T): large words, the film small in the corner. This is the view at the start.
- **Video and text** (a T in a frame): the film fills the screen, the words lie on its upper part. Captions in a film are mostly low, so the two do not meet; **Text at bottom** in the menu moves the words down. If there is room beside or under the film, the words stand there.
- **Video** (a triangle in a frame): only the film.

The film is always shown whole. Only if it almost has the shape of the screen, up to 8 percent is cut at two edges.

| Tap | For |
|---|---|
| **Example** | The guide voice, if the project has one. After the first take it is in the menu. |
| **Notes** | How to say it, and how to pronounce names. Underlined words are stressed. |
| **1 / 7** | All parts. |
| **Read**, **3 takes** | The two screens of a part: recording, and all its takes. A swipe sideways does the same. |
| A phrase, or its pencil | Rewrite it. |
| The small x at a take | Delete the take. **Undo** brings it back, with its pieces in the result. |
| Menu (three lines) | Edit the text of the whole part, the list of takes (play one, delete), record all parts in one go, play all, send, microphone, video speed, example in the headphones, delete all takes. |

The text is sent too and becomes the captions, so say exactly what is written. Other words are quickly written:

## Change words while you record

Tap a phrase in the large text and write. On a computer: the pencil at the phrase, or double-click it, or choose it and press E. In the track view of a phone: the pencil in the phrase. **Edit text** in the menu changes the whole part. On a phone the box fills the screen above the keyboard; on a computer it lies on the phrase and grows with the words. Enter saves. A script has no line breaks, so pasted ones become spaces.

The bar shows how much of its time the phrase needs with the new words. The line in it is the end of the time. Below stands the same in seconds, "1.6 of 1.9 s", and in words: **fits**, **tight** (speak up to 20 percent faster) or **too long**. The first number is the time the new words need, the second is the time there is: how long the original phrase took, and a little more than half of the pause after it, if there is one. It does not change while you write, and the original words always fit unless the film length is fixed. The syllables are there to compare: "12 syllables, was 9". The last line counts the whole part, because a long phrase and a short one can even each other out. It is only advice: you can keep any words.

- **Save** keeps the words. So does a tap anywhere else. The cross drops them. **Original** brings back the words of the project file.
- **Record** saves and records only this phrase. The film waits at its first word and starts with your voice; the other words are grey. The new take goes into the result at its place; **Undo** takes it out again. On a computer R does the same for the chosen phrase. The whole part must have been recorded once before.
- **Stress:** write `_word_`, or `_two words_`, to underline words, and take the marks away to stop it. The button with the underlined U does it for the chosen word, because the underscore is hard to find on a phone. The marks are never shown outside the box, not counted and not sent as text. Takes stay valid if only the stress changes.
- Older takes stay. Where they have the old words they are crossed with thin lines and marked "old words". If you choose such a take, the changed phrase keeps the new words, unless you tap **Use anyway**.
- Undo also brings back the old words and the old stress.
- **Film length is fixed** in the menu: switch it on if the film is finished. Then the words are measured against the film. Off, the film can still be cut to the voice, and the words are measured against your own voice.

**How good is the estimate?** It counts syllables, letters and the phrase itself, and reads numbers as they are spoken ("1940s" is nineteen forties). It learns your pace from your takes; before the first take it uses the guide voice, or an average pace. Tested with four computer voices on phrases that were not used to set it up: it was off by 11 to 13 percent on average (332 phrases; 12 to 22 percent for single words). For a phrase that is rewritten in part it was off by 9 percent, and 38 of 40 were within 20 percent. A real voice varies more, so take "tight" as a hint and not as a measurement.

The estimate is made for English. In other languages with Latin, Greek or Cyrillic letters it counts groups of vowels and letters, which is rougher and not tested, and numbers count as in English. In languages without spaces between words, or without written vowels, do not trust the numbers.

## Use the best of several takes

Behind **3 takes** on a phone, always in sight on a computer: time runs down, the script stands at the left, and every take has its own track with its wave. The track **Result** is what you hear and what is sent. Each take has its own colour, so you see which words come from where. Orange marks places that are too loud, and a take that was cut off.

| To | Computer | Phone |
|---|---|---|
| hear another take, whole | Click its name or its wave, or press its number. Also while it plays: the sound goes on at the same word. | Tap its name or its wave. |
| use a take for one phrase | Click the phrase, then the take. | Tap the phrase, then the take. |
| use a take for some words | Drag over them on its wave. | Hold your finger on its wave, then move it over them. |
| move a cut | Drag the line in **Result**. Pushed over the next cut, it removes the piece. | The same. |
| make a cut | Put the red line there, then the scissors. | The same. |
| hear from a place | Drag the red line. The film follows. | Drag its red handle. |
| delete a take | The small x at its name. | The same. |
| hear one take, without choosing it | The small triangle at its name. | Menu, **Take list**. |
| see more takes | Click **+2**, or drag sideways over the waves. | Swipe sideways over the waves. |
| zoom | The magnifiers, or Ctrl and the mouse wheel. **Film** shows all parts. | The magnifiers, or two fingers. |
| undo, redo | The bent arrows. | The same. |

Cuts go to the gap between two words. **Snap** switches that off; on a computer Alt does it for one move. At each cut the two takes cross within 12 milliseconds, at the quietest place near it.

A new take becomes the result by itself, until you have chosen or put together one by hand. Click **Guide** to hear the guide voice instead; it is never part of the result.

## The film starts with your voice

Press record and take your time. The film, the words and the wave stand still at the first word until you say it. The moment you began is matched with the first word of the plan, so a late start costs nothing, and half a second from before it is kept in the take. The first sound is never cut off.

- The page listens for a voice: a sound with a pitch that is louder than the room and lasts. Clicks, the key you pressed, breath, wind and a steady fan do not start it. It is known about 0.15 seconds after you begin, and the film then catches up.
- If it does not hear you, tap the red button again or press Space: it starts at once. After 7 seconds it reminds you. Whispering has no pitch, so it needs the tap.
- Another person who talks, a cough or a sneeze can start it. Throw that take away with the cross and begin again.
- **Record all parts:** each part waits for your voice. If you speak at once after **Next**, nothing is lost.
- The example in the headphones starts with your voice, too.
- All of this happens in the browser. No sound is sent anywhere.

## Voice effects

They are on from the start, and the defaults are meant to be left alone. The button with three sliders opens them: **On** and **Off**, **De-ess** (softer s and sh), **Compress** (loud and quiet words closer together), **Tone** (less boxy, clearer) and **Reset**. On a computer F switches them on and off, also while it plays.

- Takes always stay as they were recorded. The effects make a copy when you listen or send, so you can change your mind at any time. The waves show the recorded sound.
- One setting for all parts, and one gain for the whole film. A part that was recorded much more quietly than the others stays quieter, but less so.
- On and off play equally loud in the page. So you hear the difference and not just more volume. The voice that is sent with effects has a set loudness (-17 LUFS in one channel, about -14 on two speakers), with peaks below -1 dB.
- The file you send has both: the raw voice as always, and the voice with effects in `processed/`, with the same length and timing.
- There is no noise gate, no reverb and no noise reduction. A noisy room becomes more audible in the pauses, by about 5 dB. Then turn **Compress** down.

The order is: one gain to a working level, high-pass at 80 Hz, tone (a cut at 300 Hz, a lift at 3.5 kHz), compressor, de-esser, one gain to the final level with a peak limiter. Filters and compressor are those of the browser. The de-esser is the original [Airwindows](https://www.airwindows.com) DeEss by Chris Johnson, unchanged, compiled to WebAssembly (`app/deess.wasm`, 38 KB; source, licence and build script in `tools/deess`).

Measured with 39 readers from [LibriVox](https://librivox.org), high and low voices, sharp and soft s, 40 seconds each, with the defaults:

| | |
|---|---|
| Sharp s, against the vowels | The de-esser takes 7 dB off the sharpest third of the readers, 6 dB off the middle, 3 dB off the softest. |
| Speech without s | Changes by 0.1 dB on average, 0.5 dB at most. For one reader the range from 2 to 4.5 kHz lost 2.7 dB. |
| Loud and quiet words | The range goes from 10.9 to 8.2 dB. |
| Loudness of the file | -17.0 to -17.2 LUFS, also with a very quiet or very loud microphone. Peaks stay below -1 dB. |
| Soft s | Gets about 3 dB louder against the vowels, because the tone and the compressor lift it more than the de-esser lowers it. |

These are measurements, not a listening test.

## Good to know

- If the screen locks, a call comes or another app opens, the recording stops. That take is marked "Cut off" and is not used unless you choose it. Finished takes are never touched. If the phone drops the page, it opens again where you were.
- Takes are stored in this browser, on this device. Browsers may clear old data (Safari after seven days without a visit), so send the zip when you finish.
- On an iPhone the microphone is let go while you listen. Otherwise iOS plays quietly through the earpiece. On iOS before 16.4 the silent switch also silences the takes.
- A Bluetooth headset often sounds like a phone call. The microphone of the phone is usually better.

### On a computer

From about 1000 x 560 the page shows everything at once: the film, the buttons, the level of the microphone and the notes at the left (the notes above the tracks in a low window), then all parts, the script and the tracks. During a take the words are large and everything else stays where it is.

Hold the mouse over a button to see its name and its key.

| Key | |
|---|---|
| Space | Record, start without waiting for the voice, stop, pause. Next part when you record all in one go. |
| P | Play the result, or the example if there is no take. |
| 1 to 9 | Use this take, for the chosen phrase or the whole part. |
| Left, right | The take beside it. |
| Up, down | Other part. |
| C | Split at the red line. |
| E | Rewrite the chosen phrase. Enter saves, Ctrl Enter saves and records it. |
| R | Record only the chosen phrase. |
| F | Effects on or off. |
| Ctrl Z, Ctrl Shift Z | Undo, redo. |
| + and - | Zoom. |
| Esc | Throw the running take away, choose nothing, or close. |
| S | Send, while the whole film plays. |
| V | Change the view, in a small window. |

A project file can be dropped on the page. Where the browser cannot share files, the arrow points into a tray: save the zip and send it back yourself.

If a tab with an older version of the page is still open, it holds the storage. The page says so and goes on when that tab is closed.

## Make a project file

### With Claude

This repo has a skill for [Claude Code](https://claude.com/claude-code) that does the work: it splits the script into parts, marks stress and breaths, finds the times, builds the file and checks it. Give it a script and, if you have them, a film, a guide voice or subtitles, and say "make a voicebooth file". It also reads the zip that comes back.

In a clone of this repo it is there already. To have it everywhere, copy its folder; the programs are inside:

```sh
cp -r .claude/skills/make-voicebooth-file ~/.claude/skills/
```

### By hand

Needs Python 3.9 or later and ffmpeg (on `PATH`, in `$FFMPEG`, or from the `imageio-ffmpeg` package).

```sh
python3 tools/build_project.py my-film.json
python3 tools/build_project.py --video film.mp4 --script script.txt --timings timings.json -o film.voicebooth
```

`my-film.json`; paths are relative to this file, only `video` and `script` are needed:

```json
{
  "title": "Paper boat",
  "video": "film.mp4",
  "script": "script.txt",
  "timings": "timings.json",
  "sheet": "reading-sheet.md",
  "guide": "guide-voice.wav",
  "out": "paper-boat.voicebooth"
}
```

| Input | Format |
|---|---|
| `video` | Anything ffmpeg reads. It is made smaller (540 on the short side) so that the file stays under 40 MB. |
| `script` | Plain text. An empty line starts a new block. `_word_` or `_two words_` is stressed; the marks are not part of the text. |
| `timings` | `{"words": [[start, end, "word"], ...]}` in seconds of the film, with optional `"phrases": ["...", ...]` or `"captions": [[start, "line", "line"], ...]` that together have the same words. Or an `.srt` or `.vtt` file: each entry is a phrase. Without timings the text is spread over the film by its length. |
| `sheet` | Reading sheet in Markdown. Table rows `\| 1 \| what to say \| how it should feel \|`, one for each block. In the second column `/` is a breath, `**bold**` is a stressed word (not used for a block that has `_marks_` in the script), and a word spelled differently from the script ("nineteen forties" for "1940s") is shown as its spoken form. A list under the line `**Names and words**` with `- Name: how to say it.` is shown too. |
| `hints` | Instead of a sheet: a list of delivery hints, one for each block. |
| `say_as` | Instead of the names list: `{"Name": "how to say it"}`. |
| `guide` | A guide voice with the same time as the film. If left out, the sound of the video is used. `false`: no guide. |
| `film_fixed` | `true` if the film is finished and cannot get longer. |
| `id` | Names the project in the browser. The same `id` later finds the same takes. Default: from the title. |

Build again with a changed script and open the new file: blocks whose text did not change keep their takes. Takes of removed or changed blocks go into the export under `other-takes/old-script-*.wav`.

### The `.voicebooth` file

A zip with `project.json` and a video (H.264 and AAC; the guide voice is its sound track).

```json
{
  "format": "voicebooth-project", "version": 1,
  "id": "demo", "title": "Paper boat", "video": "video.mp4",
  "guide": true, "length": 16.5, "timed": true,
  "blocks": [{
    "text": "A paper boat sets off.", "hint": "Plain.",
    "say": [["boat", "BOHT"]],
    "words": [[0.9, 1.0, "A"], [1.0, 1.4, "paper"], [1.4, 1.7, "boat"], [1.7, 1.9, "sets"], [1.9, 2.2, "off."]],
    "phrases": [0, 3], "breaths": [3], "stress": [2]
  }]
}
```

Times are seconds of the film. `phrases`, `breaths` and `stress` are word numbers, counted from 0.

## Read the zip

```sh
python3 tools/import_takes.py demo-voice-2026-01-31.zip out/
```

Python standard library only. It cuts the result of each part to its speech, puts the takes one after another with the planned pauses, and writes `voice.wav` (48 kHz, mono, 24-bit), `script.txt`, `script.json` (`{"say": ["phrase | phrase", ...], "stress": [[2], ...]}`, stressed words as numbers from 0), `script-marked.txt` (the same text with the stressed words as `_word_`; the build program reads it) and `timings.json` (`words`, `captions`, `thoughts`, `end`; the times are rough, run your own aligner for exact ones). It stops if a block has no take, unless you add `--allow-missing`. If the effects were on, it takes the voice with effects; `--raw` takes the recorded one. `--no-trim` keeps takes whole.

### The zip

```
voicebooth.json
chosen/block-01.wav              the result, one for each recorded block
processed/block-01.wav           the same with voice effects, only if they are on
other-takes/block-01-take-02.wav
other-takes/old-script-01.wav
```

`voicebooth.json` has `format` (`voicebooth-takes`), `version`, `project`, `title`, `text` (the final script), `film_length`, `film_fixed`, `tail` (seconds after the last word), `effects` (the settings of the voice effects) and `blocks`. Each block:

| Field | Meaning |
|---|---|
| `number`, `text`, `original_text`, `changed` | The words spoken in the chosen take, and the words of the project file. |
| `changes` | The phrases with other words than the project file: `phrase` (from 1), `original`, `text` (the script now, empty if left out), `recorded` (`false`: the voice does not say it yet), and then `heard`. `import_takes.py` prints them, so that you can check facts. |
| `planned`, `gap_before`, `film` | Planned length, planned pause before the block, and its place in the guide film. Seconds. |
| `take` | `null`, or `file`, `number`, `length`, `speech` (`[from, to]` in the WAV), `spoken` (its length), `pace` (1 is the planned speed), `picture_starts` (where in the WAV the picture started; the sound before it is kept for early voices), `peak_db`, `level_db`, `lost_samples`, `cut_off` (the phone ended the take), `voice_processing` (`false`: the browser says the sound is raw; `null`: it does not say), `problem`, `recorded`. |
| `phrases`, `words` | Rough times inside the WAV of `take`. They follow the pauses and the sound of the takes, also across cuts. |
| `take.processed` | Only with voice effects on: the file with the effects. Same length and same timing as `file`. |
| `take.pieces` | Only if the result is made from several takes: for each piece `take` (number), `file`, `from` and `to` (seconds in that file), `at` (where it starts in the result) and `text`. |
| `take.film_cuts` | The same cuts in seconds of the film. |
| `other_takes` | As `take`, with the `text` of each. If the result is made from several takes, all of them are here, untouched. A take of a single phrase has its number in `phrase` and `film_starts`, the second of the film where it began. |

The WAV files in `chosen` and `other-takes` are raw: 48 kHz, mono, 24-bit, with echo cancellation, noise suppression and automatic gain switched off, and never the guide voice, except what the microphone hears. Use headphones with the guide.

## Browsers

| | State |
|---|---|
| Chromium, computer and phone size (360 to 430 wide, and on its side) | Tested on Linux by touch, mouse and keys, with a fake microphone: recording without lost samples, the start by voice, tracks and cuts, rewriting a phrase and recording only that one, change of take without a gap, picture and sound within one picture of the film, interruptions, sharing, voice effects, export, import. |
| WebKit, phone size | Tested on Linux with a tone as the microphone, also the tracks, rewriting, voice effects and the start by voice. This is the engine of Safari, not Safari on an iPhone: no real microphone, share sheet or file picker. Some builds stop films above about 1 MB that come from a `blob:` address. The page notices and gives them the film as a `data:` address. |
| A real iPhone, a real Android phone, a real Mac | Not tested yet. |
| Firefox, computer | Tested on Linux with a fake microphone: opening, recording without holes, the start by voice, the three views, tracks and cuts, rewriting, listening, reload, the film, voice effects, export, import. It needs a sound output (speakers or headphones), also to record. After the first take it asks whether the page may keep its data; recording goes on whatever you answer. |

## Work on it

No build step and no dependencies in the page. `python3 -m http.server` in this folder, then open `http://localhost:8000`. (Opening `index.html` as a file does not work, because browsers block modules there.)

When you change a file of the page, raise the number after `?v=` everywhere (`index.html`, `app/*.js`) and `VERSION` in `app/app.js`, so that no browser mixes old and new files.

How well the start by voice works, measured with 52 recordings of real readers and 64 of computer voices, each loud, quiet, in a room, beside a fan and after a click (812 starts). None was missed and none began too early. For the computer voices the start was found within 50 ms in 95 of 100 cases (beside a loud fan within 0.1 s, once 0.4 s). For the real readers the median was within 30 ms; up to 0.5 s in some cases, mostly where a breath is heard before the word. The half second kept before the start covers this. In 5 seconds of other sounds it started by mistake: never with mouse clicks, wind, rain, footsteps, vacuum cleaners or washing machines; for 1 of 24 keyboards, 4 of 24 knocks and engines, 5 of 24 loud breaths, 8 of 24 ticking clocks close to the microphone, 11 of 24 coughs and 15 of 24 sneezes.

Tests: `npm install`, `npx playwright-core install chromium`, `npm test`. They also need `python3`. The WebKit tests run only with `WEBKIT=default` after `npx playwright-core install webkit`, the Firefox tests only with `FIREFOX=default` after `npx playwright-core install firefox`. `SITE=https://zdavison.github.io/voicebooth/ npm test` runs the tests against the live page. `python3 tools/make_demo.py` makes the demo again.

## Licences

Code, icons and demo: MIT, see [LICENSE](LICENSE). The font in `fonts/` is IBM Plex Sans Condensed (unchanged files of the Fontsource package), SIL Open Font License 1.1, see [fonts/OFL.txt](fonts/OFL.txt).
