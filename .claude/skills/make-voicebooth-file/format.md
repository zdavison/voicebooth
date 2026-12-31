# Formats

## The build file (`NAME.json`)

Paths are relative to this file. Only `script` is needed. The command line has the same names: `--script`, `--video`, `--guide`, `--no-guide`, `--timings`, `--sheet`, `--title`, `--id`, `--wpm`, `-o`.

| Key | Value |
|---|---|
| `script` | Text file. An empty line starts a new part. |
| `video` | Any film ffmpeg reads. It is made smaller (540 on the short side, H.264). Left out: a plain film is made. |
| `guide` | A sound or video file with the guide voice, starting with the film. Left out: the sound of the video is used. `false`: no guide. |
| `timings` | `{"words": [[start, end, "word"], ...]}` in seconds of the film, or an `.srt` / `.vtt` file. Optional in the JSON: `"phrases": ["...", ...]` or `"captions": [[start, "line", "line"], ...]` with the same words. Small differences to the script are fine; the script counts. |
| `starts` | Instead of `timings`: where each part begins, in seconds of the film, one entry for each part: `[0.8, 7.5, [15, 21.5]]`. A pair is start and end. The words get a natural speed from there, or faster if the next part comes sooner. |
| `wpm` | Words a minute where times are estimated. Default 150. Calm 130, lively 170. |
| `sheet` | Reading sheet in Markdown, see SKILL.md. |
| `hints` | Instead of a sheet: a list of directions, one for each part. No stress and no breaths then. |
| `say_as` | `{"Dr. Lee": "doctor LEE"}`, in addition to the names in the sheet. |
| `film_fixed` | `true` if the film is finished and cannot get longer. Then the page measures new words against the film, not against the voice. Default `false`. |
| `title`, `id`, `out` | Name on the screen; name in the browser (default: from the title); the new file. |

Which times are used: `timings`, else `starts`, else the pauses of `guide`, else the text length over the film, else the text length at `wpm`.

## The `.voicebooth` file

A zip (entries stored or deflated) with `project.json` and one video. The guide voice is the sound track of the video.

```json
{
  "format": "voicebooth-project",
  "version": 1,
  "id": "singing-kettle",
  "title": "The singing kettle",
  "video": "video.mp4",
  "guide": true,
  "length": 6.2,
  "timed": false,
  "blocks": [
    {
      "text": "This kettle sings, and nobody knows why.",
      "hint": "A small secret.",
      "say": [["kettle", "KET-ul"]],
      "words": [[0.6, 0.85, "This"], [0.85, 1.25, "kettle"], [1.25, 1.7, "sings,"], [2.0, 2.15, "and"],
                [2.15, 2.6, "nobody"], [2.6, 2.9, "knows"], [2.9, 3.3, "why."]],
      "phrases": [0, 3],
      "breaths": [3],
      "stress": [2]
    }
  ]
}
```

- `blocks` are the parts. `text` is the words joined with single spaces.
- `words`: start and end in seconds of the film, rising, none past `length`. Each word keeps its punctuation. A word is what stands between spaces.
- `phrases`: numbers of the words that start a caption line, from 0. The first is 0. 3 to 9 words each is good.
- `breaths`: the breath comes before this word. `stress`: underlined words (in a script for the build program: `_word_`; never write underscores into `text`). Both are word numbers.
- `hint`, `say`, `breaths`, `stress` may be empty. `say` pairs are shown only if the words are in the text.
- `timed` is true if word times were given, false if they were estimated.
- `film_fixed` (optional, default `false`): the film is finished, so new words must fit its times. The reader can change it in the menu.
- `length` is the length of the video, within 0.3 s.

The video for every phone: H.264, 8-bit 4:2:0 (`yuv420p`), AAC sound, 540 on the short side is enough and 1080 is the most, a key frame twice a second (`-g 12`) so that jumping to a part is quick, `+faststart`. Upright, square and wide films all work. The whole file: at most 40 MB, because a phone holds it in memory; under 15 MB is better. If the film has its own captions, they should be in the lower half: the page puts the words on the upper part.
