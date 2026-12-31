# voicebooth

Record a voiceover in time with a film, one block of the script at a time: <https://zdavison.github.io/voicebooth/>

Open a project file, press Space, read. The words light up in time with the picture. Keep as many takes as you like, play the film with the best ones, and export one zip. Everything stays in the browser: no upload, no account, no analytics, no requests to other sites.

## Record

1. **Open a project file** (`.voicebooth`), or try the demo, or start from a plain video and a script (the timing is then only a guess from the length of the text).
2. **Turn on the microphone**, say something, watch the level.
3. **Space** starts: 3, 2, 1, then the film runs without sound. **Space** stops. **Esc** throws the take away. The arrow keys change the block. "Record all in one go" uses Space to step to the next block, with one beat between.
4. The yellow mark on the bar is the planned length. It is a guide, not a limit. You may run over it; recording goes on until you stop.
5. If a line feels wrong, **Edit words**. Say exactly what is written: the text is exported and becomes the captions.
6. **Play the film**, then **Export**, then send the zip.

Takes are stored in this browser, on this device. "Erase all takes" removes them.

## Make a project file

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
| `script` | Plain text. An empty line starts a new block. |
| `timings` | `{"words": [[start, end, "word"], ...]}` in seconds of the film, with optional `"phrases": ["...", ...]` or `"captions": [[start, "line", "line"], ...]` that together have the same words. Or an `.srt` or `.vtt` file: each entry is a phrase. Without timings the text is spread over the film by its length. |
| `sheet` | Reading sheet in Markdown. Table rows `\| 1 \| what to say \| how it should feel \|`, one for each block. In the second column `/` is a breath, `**bold**` is a stressed word, and a word spelled differently from the script ("nineteen forties" for "1940s") is shown as its spoken form. A list under the line `**Names and words**` with `- Name: how to say it.` is shown too. |
| `hints` | Instead of a sheet: a list of delivery hints, one for each block. |
| `say_as` | Instead of the names list: `{"Name": "how to say it"}`. |
| `guide` | A guide voice with the same time as the film. If left out, the sound of the video is used. `false`: no guide. |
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

Python standard library only. It cuts each chosen take to its speech, puts the takes one after another with the planned pauses, and writes `voice.wav` (48 kHz, mono, 24-bit), `script.txt`, `script.json` (`{"say": ["phrase | phrase", ...]}`) and `timings.json` (`words`, `captions`, `thoughts`, `end`; the times are rough, run your own aligner for exact ones). It stops if a block has no take, unless you add `--allow-missing`. `--no-trim` keeps takes whole.

### The zip

```
voicebooth.json
chosen/block-01.wav              one for each recorded block
other-takes/block-01-take-02.wav
other-takes/old-script-01.wav
```

`voicebooth.json` has `format` (`voicebooth-takes`), `version`, `project`, `title`, `text` (the final script), `film_length`, `tail` (seconds after the last word) and `blocks`. Each block:

| Field | Meaning |
|---|---|
| `number`, `text`, `original_text`, `changed` | The words spoken in the chosen take, and the words of the project file. |
| `planned`, `gap_before`, `film` | Planned length, planned pause before the block, and its place in the guide film. Seconds. |
| `take` | `null`, or `file`, `number`, `length`, `speech` (`[from, to]` in the WAV), `spoken` (its length), `pace` (1 is the planned speed), `picture_starts` (where in the WAV the picture started; the sound before it is kept for early voices), `peak_db`, `level_db`, `lost_samples`, `problem`, `recorded`. |
| `phrases`, `words` | Rough times inside the WAV of the chosen take: the plan stretched over the speech. |
| `other_takes` | As `take`, with the `text` of each. |

The WAV files are raw: 48 kHz, mono, 24-bit, with echo cancellation, noise suppression and automatic gain switched off, and never the guide voice, except what the microphone hears. Use headphones with the guide.

## Browsers

| | State |
|---|---|
| Chrome, Edge on a computer | Tested in Chromium on Linux with a fake microphone. |
| A real microphone, a real Mac | Not tested yet. |
| Safari on a Mac, iPhone, iPad | Written for, not tested. Safari may erase stored takes after seven days without a visit, so export soon. |
| Firefox | The page, a WebM project and the storage were tried in Firefox on Linux. Recording was not: the test computer has no sound device. |
| Chrome on Android | The layout is tested at phone size. The microphone is not tested on a real phone. |

If the phone locks or you change to another app, recording stops and the take is kept.

## Work on it

No build step and no dependencies in the page. `python3 -m http.server` in this folder, then open `http://localhost:8000`. (Opening `index.html` as a file does not work, because browsers block modules there.)

Tests: `npm install`, `npx playwright-core install chromium`, `npm test`. They also need `python3`. `SITE=https://zdavison.github.io/voicebooth/ npm test` runs them against the live page. `python3 tools/make_demo.py` makes the demo again.

## Licences

Code and demo: MIT, see [LICENSE](LICENSE). The font in `fonts/` is Atkinson Hyperlegible Next, SIL Open Font License 1.1, see [fonts/OFL.txt](fonts/OFL.txt).
