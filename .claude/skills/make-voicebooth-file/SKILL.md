---
name: make-voicebooth-file
description: Make a .voicebooth file, ready to record on a phone, from a script and, if there is one, a video, a guide voice or word timings. Use when someone asks to "make a voicebooth file", "prepare this script for recording", "I want to record a voiceover for this video", "set up a teleprompter for my narration", or to read back the zip that voicebooth sends.
---

# Make a .voicebooth file

voicebooth (<https://zdavison.github.io/voicebooth/>) is a free page for recording a voiceover on a phone. It shows a film and lights up the words in time, one part of the script after another. It opens one file, `name.voicebooth`. Your job: turn what the person has into that file, check it, and say how to use it.

The programs are in `scripts/` next to this file. Run them from there with their full path; they work from any folder. They need Python 3.9 or later and ffmpeg. If ffmpeg is missing, `uv run --with imageio-ffmpeg SCRIPT ...` brings one, or a venv with `pip install imageio-ffmpeg`. For the plain `ffmpeg` commands below, get its path once: `uv run --with imageio-ffmpeg python -c "import imageio_ffmpeg as f; print(f.get_ffmpeg_exe())"`, and set `FFMPEG` to it; then the programs find it too. `ffprobe` is not needed: `ffmpeg -i FILE` prints length and size. Everything runs on this computer. Do not upload the person's script, film or voice anywhere, and do not use paid services.

## 1. See what there is

Only a script is needed. Look at the files before you ask, and ask only what you cannot find out.

| There is | Do |
|---|---|
| Script only | Leave out `video`. A plain film is made: the part number and a bar, at 150 words a minute. |
| Video, no voice, no times | Look at the film (one picture a second: `ffmpeg -i film.mp4 -vf fps=1,scale=240:-2,tile=6x5 -frames:v 1 look.png`), decide where each part belongs, and give `starts`. If the pictures do not tell, leave it out: the parts are spread over the film. |
| Guide voice (someone already read it, or a computer voice) | Give it as `guide`. It must start at the same moment as the film. The times come from its pauses, mostly within 0.2 s. For exact times see below. If the voice is already in the film, give the film itself as `guide`. |
| Word times, or `.srt` / `.vtt` | Give them as `timings`. |
| The film has only music or noise | `"guide": false`. |
| Video, no script | Get the words with `scripts/time_voice.py` and let the person correct them. |

Exact word times from a guide voice: `uv run --with faster-whisper scripts/time_voice.py guide.wav --script script.txt -o timings.json`. It is free and runs here; the first run downloads a model of about 500 MB. Worth it when the words must match the picture closely; ask before the download.

If the words are longer than the film, the build stops or the check says how fast each part is. Then tell the person and offer: fewer words (their choice which), or a longer film. A film that holds its last picture for 4 more seconds: `ffmpeg -i film.mp4 -vf tpad=stop_mode=clone:stop_duration=4 -c:a copy longer.mp4`.

## 2. Write script.txt

Plain text, only words that are said, an empty line between parts. **Do not change the person's words.** The text is recorded, sent back and used for captions. Leave out titles, scene directions and speaker names, and say that you did. If a sentence is hard to say, suggest a change in your answer; make it only after a yes.

A stressed word may be marked in the script as `_word_`, several together as `_two words_`. The marks are not words: they are not said, shown or sent, the word is underlined. Use them if the person's script has them, or if there is no sheet. If a part has marks in the script, they count and the `**word**` of the sheet does not.

Keep the original next to it as `original.txt` with the same words but without your splits, so that the check can compare. If the person's file holds only spoken words, compare with that file.

Splitting into parts:
- One part is one thought that is said in one go: about 5 to 10 seconds, 12 to 25 words, one to three short sentences. Never over 12 seconds.
- Split at a full stop. Split where the voice would turn: a new place, a "but", the point of the story. A strong last sentence may stand alone.
- A sentence of more than about 25 words cannot be split at a full stop: split it at a comma or colon, and mark breaths.
- Keep the person's own paragraphs where they fit these lengths.
- With a film, a part should not run over a cut that needs its own words.

## 3. Write sheet.md

One table row for each part, in the same order. The first cell is the number.

```
| 1 | This **kettle** has a crack in it, / and that is why it **sings**. | A small secret, told with a smile. |
| 2 | When the water gets hot, / steam pushes through the **crack**. | Slower. Let us see it. |

**Names and words**
- Tossk: rhymes with "bosk".
```

- Second cell: the same words as the script. `/` is a short breath, `**word**` is a stressed word. If a number or a sign is said in a special way, write the spoken form ("nineteen forties" for "1940s"); it is then shown in the notes. Anything else that differs is a mistake, and the build names it.
- Stress one or two words in a sentence: the new thing, or the one that is compared. Not every noun. If everything is stressed, nothing is.
- Breaths: at commas and between sentences where a real pause helps, at most one for each 6 to 8 words.
- Third cell, the direction: one or two short sentences the reader can act on: a feeling, a speed, a person to talk to. "Tell it to one friend." "Slower, the number is the surprise." Not "be engaging". Make the parts differ, or say nothing new.
- Names and words: names, foreign words, and words with two readings (lead, live, read). Write how it sounds in plain letters with the stressed part in capitals: `DUN-marrow`. **Do not invent how a real name is said**: ask, or mark it as a guess in your answer. A name with a full stop in it ("Dr. Lee") goes into `say_as` in the JSON file.
- A lone dash counts as a word. If the script has " - ", ask whether you may write it as a comma or join it to the word before.

On a phone the reader sees direction and names under Notes, not all the time. Do not put anything there that must be read aloud.

## 4. Build

Write `NAME.json` next to the other files, in a new folder beside the person's files. Do not change their files.

```json
{
  "title": "The singing kettle",
  "script": "script.txt",
  "video": "kettle.mp4",
  "guide": "guide.wav",
  "sheet": "sheet.md",
  "out": "singing-kettle.voicebooth"
}
```

```sh
python3 scripts/build_project.py NAME.json
python3 scripts/check_project.py singing-kettle.voicebooth --script original.txt
```

If the film is finished and will not be cut to the voice, add `"film_fixed": true`. The reader can rewrite a phrase while recording, and the page then says "too long for the film" where new words do not fit.

Every key, and the inside of the file, is in [format.md](format.md). Read it when you use `starts`, `timings`, `wpm` or `say_as`, or when you write a project file without the build program.

`title` also makes the `id`. The same `id` finds the same takes in the browser: keep it when you correct a script, choose another one for another film.

## 5. Check before you hand it over

The build runs the check too; run it once more against the original words.

- **PROBLEM**: not ready. Correct it and build again.
- **Note**: decide. "speed 1.00" is a calm 150 words a minute. Up to 1.3 is lively, over 1.5 is hard to say. Too long for one take: split. No direction note: write one.
- Read the table once: does each part start with the right words, at a sensible time?
- With a video: take pictures at two or three part starts and see if the words belong there (`ffmpeg -ss SECONDS -i film.mp4 -frames:v 1 x.png`).

A file under 15 MB is easy to send to a phone. 40 MB is the limit.

## 6. Hand it over

Tell the person, briefly:

1. Where the file is, how many parts, how long.
2. What you estimated or made up: times, speed, the plain film, how names are said, stress and directions. What you left out of their text.
3. What to do:
   - Send the `.voicebooth` file to the phone (AirDrop, cable, their own cloud or mail) and save it in Files or Downloads.
   - Open <https://zdavison.github.io/voicebooth/> in Safari (iPhone) or Chrome (Android), not inside a mail or chat app. **Open voicebooth file**.
   - Red button, wait for "Speak", read. The film starts with the voice, so there is no hurry. Tap again to stop. In a loud room, or if the voice is not heard, a second tap starts it. The triangle plays it, the red button records another take, the triangle with a bar goes to the next part. The three buttons with a frame and a T change the view: video, video and text, or text.
   - **3 takes** (their number) shows all takes of a part as tracks. Tap a take to use it; the small x deletes it, with Undo. Or tap a phrase first to use it only there. The track Result is what is sent.
   - To change words, tap a phrase in the large text, or its pencil, and rewrite it. `_word_` marks a stressed word. A bar shows if the new words fit in the time. The red dot beside it records only that phrase.
   - The button with three sliders is for the voice effects. They are on and need no change. Off gives the plain voice.
   - After the last part **Finish**, then the arrow out of a box, and send the zip back to you.
   - A quiet room, the phone a hand's width from the mouth. Do it in one sitting: the takes are only on that phone until they are sent.

Do not say that the times are exact if they were estimated. The reader does not have to keep to them; the film is matched to the voice later.

## 7. When the zip comes back

```sh
python3 scripts/import_takes.py NAME-voice-DATE.zip out/
```

It writes `voice.wav` (the chosen take of each part, or the result put together from pieces of several takes, with the planned pauses), `script.txt` (the words as recorded, with changes made on the phone), `script.json` and `timings.json` (rough times). It prints takes that were too loud, too quiet or cut off: tell the person which part to record again. Under "Changed words" it lists every phrase that was rewritten, old and new, and says where the voice still has the old words. Check the facts in the new ones (numbers, names, dates) and ask about what you cannot confirm. "Changed emphasis" lists phrases where only the stress moved; there is nothing to check. `script-marked.txt` holds the final text with the stressed words as `_word_`. `--allow-missing` leaves silence for parts without a take.

The voice has light effects (even level, softer s, a little clearer) if they were on in the page, which is the default. The program says which voice it used. `--raw` gives the voice as recorded, with exactly the same length and timing; use it if the person wants to treat the voice themselves. Do not add a second de-esser or compressor to the voice with effects.

`voice.wav` has its own length. To put it under the film, cut the film to the new times in `timings.json`, or ask how they want it. Do not stretch the voice.

## New versions

This folder holds the only copy of the programs; `tools/` in <https://github.com/zdavison/voicebooth> starts these. For a newer version, copy the folder again.
