<p align="center"><img src="assets/logo.svg" alt="SubtitleForge logo" width="96" height="96"></p>

# SubtitleForge

An offline subtitle studio. See the sound as a waveform, drag lines until they snap to the speech, check them against
broadcast limits, repair them with one click and export SRT, VTT, ASS or SBV.

[Türkçe](README.tr.md) · [User guide](docs/USER_GUIDE.md) · [Architecture](docs/ARCHITECTURE.md) · [Limitations](docs/KNOWN_LIMITATIONS.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md)

![Studio with waveform, checks and preview](docs/screenshots/studio-dark-en.png)

## What it does

- **Waveform timeline.** WAV files are read piece by piece, so hours of sound are possible. The sound of MP4, WebM, MP3
  and others comes from the decoder of the browser. Drag a line or one of its edges; it snaps to the borders of speech
  and stops at its neighbours. Everything also works with the keyboard.
- **Quality check.** Reading speed, line length, number of lines, shortest and longest time, overlaps, gaps, empty and
  damaged lines. Profiles: Netflix Turkish, Netflix English, BBC style, a YouTube suggestion, and your own limits.
- **Repair.** Breaks and divides long lines, resolves overlaps, keeps gaps and gives more reading time. It never changes
  a word, and undo brings everything back. What cannot be solved stays in the list.
- **Dictionary.** Replace many words at once, with a preview, whole words, Turkish `i/İ` and `ı/I`, and regular
  expressions. An endless expression is stopped after three seconds.
- **Encodings.** UTF-8, UTF-16 and Windows-1254 are recognised. If a file allows several answers, SubtitleForge says so
  and you can read it differently. A letter that the chosen encoding lacks is refused by name, never turned into `?`.
- **Formats.** Reads SRT, VTT, ASS and SBV; writes those and plain text.
- **Many files at once,** with shift, repair and dictionary, as single files or one ZIP.
- **Preview** in 16:9 and 9:16, English and Turkish, dark and light.

| Dictionary (light, Turkish) | Vertical video (light, English) | Many files (dark, Turkish) |
|---|---|---|
| ![Dictionary](docs/screenshots/studio-light-tr.png) | ![Vertical](docs/screenshots/vertical-light-en.png) | ![Many files](docs/screenshots/batch-dark-tr.png) |

## Start

**Download:** the portable ZIP and its `SHA256SUMS.txt` are on the [releases page](https://github.com/zaferaltun05/subtitle-forge/releases/latest).

You need [Node.js](https://nodejs.org) 22.18 or newer and a current browser. There is nothing to install.

- **Package:** unpack the ZIP and open `start-subtitleforge.cmd` (Windows) or run `sh start-subtitleforge.sh`.
- **Source:** `npm start`

The page opens at `http://127.0.0.1:47870`. `SUBTITLEFORGE_PORT` chooses another port.

## Where the limits come from

| Profile | Limits | Source |
|---|---|---|
| Netflix, Turkish | 17 characters/s, 42 per line, 2 lines, 5/6 s to 7 s, 2 frames gap | Netflix [Turkish guide](https://partnerhelp.netflixstudios.com/hc/en-us/articles/215342858), [general requirements](https://partnerhelp.netflixstudios.com/hc/en-us/articles/215758617), [timing](https://partnerhelp.netflixstudios.com/hc/en-us/articles/360051554394) |
| Netflix, English | 20 characters/s, otherwise the same | Netflix [English guide](https://partnerhelp.netflixstudios.com/hc/en-us/articles/217350977) |
| BBC style | 180 words/min, 37 per line, 2 lines, 1 s | Secondary sources; the BBC pages could not be read while this was written. The shortest time is our choice. |
| YouTube suggestion | 20 characters/s, 42 per line, 1 s to 7 s | Our suggestion. YouTube [names no limits](https://support.google.com/youtube/answer/2734698). |

The Netflix numbers are those for adults. The profiles cover numbers, not whole style guides: passing the check does not
mean that a broadcaster accepts the file. SubtitleForge has no connection to these companies.

## Privacy

The server listens only on your own computer, keeps nothing and writes nothing. Your work is saved in your browser.
Videos and sounds never leave the page, not even to the local server.

## Development

```bash
npm ci              # only for the tools: TypeScript and playwright-core
npm run typecheck
npm test            # 105 tests
npm run test:ui     # 14 checks in a real Chrome; BROWSER_CHANNEL=msedge for Edge
npm run package     # releases/v1.1.0/ with SHA256SUMS.txt
npm run smoke       # unpacks the ZIP in an empty folder and uses it
```

The program itself has no dependencies.

## How it was made

SubtitleForge was developed with AI coding agents (Claude Code and Antigravity) under human direction. The review notes are in [docs/REVIEW.md](docs/REVIEW.md).

## Licence

[MIT](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
