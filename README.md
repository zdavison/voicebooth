# voicebooth

Record a voiceover in time with a film, one block of the script at a time: <https://zdavison.github.io/voicebooth/>

Made for the phone, works on a computer. Open a project file, press the red button, read. The words light up in time with the film. Keep as many takes as you like, then send one zip. Everything stays in the browser: no upload, no account, no analytics, no requests to other sites.

## Record

Use Safari on an iPhone or Chrome on Android.

1. Save the `.voicebooth` file on the phone. Open the page in Safari or Chrome itself, not inside a mail or chat app, and tap **Open voicebooth file**.
2. Tap the red button. The phone asks for the microphone the first time. After 3, 2, 1 the film runs and you read. Tap again to stop. The time at the top shows how long you speak and how long the plan is. The plan is a guide, not a limit.
3. **Play** the take. The red button records another one. **Next** goes to the next part.
4. **Finish** plays the whole film with your takes. **Send** opens the share sheet. If the phone cannot share a zip, it is saved in Downloads.

The button at the top right changes the view, also while you record:

- **Text**: large words, the film small in the corner. This is the view at the start.
- **Video and text**: the film fills the screen, the words lie on its upper part. Captions in a film are mostly low, so the two do not meet; **Text at bottom** in the menu moves the words down. If there is room beside or under the film, the words stand there.
- **Video**: only the film.

The film is always shown whole. Only if it almost has the shape of the screen, up to 8 percent is cut at two edges.

| Tap | For |
|---|---|
| **Example** | The guide voice, if the project has one. After the first take it is in the menu. |
| **Notes** | How to say it, and how to pronounce names. Underlined words are stressed. |
| **1 / 7** | All parts. A tick means recorded. |
| **Take 2, 7.1 s** | All takes of this part: choose, play, delete. |
| **...** | Edit the text, record all parts in one go, play all, send, microphone, video speed, example in the headphones, delete all takes. |

If you change words, say exactly what is written: the text is sent too and becomes the captions.

Good to know:

- If the screen locks, a call comes or another app opens, the recording stops. That take is marked "Cut off" and is not used unless you choose it. Finished takes are never touched. If the phone drops the page, it opens again where you were.
- Takes are stored in this browser, on this device. Browsers may clear old data (Safari after seven days without a visit), so send the zip when you finish.
- On an iPhone the microphone is let go while you listen. Otherwise iOS plays quietly through the earpiece. On iOS before 16.4 the silent switch also silences the takes.
- A Bluetooth headset often sounds like a phone call. The microphone of the phone is usually better.

On a computer: **Space** starts and stops, and goes to the next part when you record all in one go. **Esc** throws the take away, the arrow keys change the part, **V** changes the view. A project file can be dropped on the page.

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
| `take` | `null`, or `file`, `number`, `length`, `speech` (`[from, to]` in the WAV), `spoken` (its length), `pace` (1 is the planned speed), `picture_starts` (where in the WAV the picture started; the sound before it is kept for early voices), `peak_db`, `level_db`, `lost_samples`, `cut_off` (the phone ended the take), `voice_processing` (`false`: the browser says the sound is raw; `null`: it does not say), `problem`, `recorded`. |
| `phrases`, `words` | Rough times inside the WAV of the chosen take: the plan stretched over the speech. |
| `other_takes` | As `take`, with the `text` of each. |

The WAV files are raw: 48 kHz, mono, 24-bit, with echo cancellation, noise suppression and automatic gain switched off, and never the guide voice, except what the microphone hears. Use headphones with the guide.

## Browsers

| | State |
|---|---|
| Chromium, computer and phone size (360 to 430 wide, and on its side) | Tested on Linux by touch and by keys, with a fake microphone: recording without lost samples, picture and sound within one picture of the film, interruptions, sharing, export, import. |
| WebKit, phone size | Tested on Linux with a tone as the microphone. This is the engine of Safari, not Safari on an iPhone: no real microphone, share sheet or file picker. Some builds stop films above about 1 MB that come from a `blob:` address. The page notices and gives them the film as a `data:` address. |
| A real iPhone, a real Android phone, a real Mac | Not tested yet. |
| Firefox, computer | Tested on Linux with a fake microphone: opening, recording without holes, the three views, listening, reload, the film, export, import. It needs a sound output (speakers or headphones), also to record. After the first take it asks whether the page may keep its data; recording goes on whatever you answer. |

## Work on it

No build step and no dependencies in the page. `python3 -m http.server` in this folder, then open `http://localhost:8000`. (Opening `index.html` as a file does not work, because browsers block modules there.)

When you change a file of the page, raise the number after `?v=` everywhere (`index.html`, `app/*.js`), so that no browser mixes old and new files.

Tests: `npm install`, `npx playwright-core install chromium`, `npm test`. They also need `python3`. The WebKit test runs only with `WEBKIT=default` after `npx playwright-core install webkit`, the Firefox test only with `FIREFOX=default` after `npx playwright-core install firefox`. `SITE=https://zdavison.github.io/voicebooth/ npm test` runs the tests against the live page. `python3 tools/make_demo.py` makes the demo again.

## Licences

Code and demo: MIT, see [LICENSE](LICENSE). The font in `fonts/` is Atkinson Hyperlegible Next, SIL Open Font License 1.1, see [fonts/OFL.txt](fonts/OFL.txt).
