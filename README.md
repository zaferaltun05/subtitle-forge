# SubtitleForge

<p align="center">
  <img src="assets/logo.svg" alt="SubtitleForge Logo" width="120" height="120" />
</p>

**SubtitleForge** is a 100% offline, zero-dependency TypeScript subtitle studio for editing **SRT**, **WebVTT (`.vtt`)**, styled **ASS**, and **TXT** captions with live synchronized video preview, 16:9 / 9:16 vertical aspect toggles, timing shifts, overlap auto-fixing, reading-speed (CPS) checks, batch conversion, and optional local `whisper.cpp` / `FFmpeg` detection.

- **Turkish documentation:** [README.tr.md](README.tr.md)
- **User Guide:** [docs/USER_GUIDE.md](docs/USER_GUIDE.md)
- **Architecture:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **Security Policy:** [SECURITY.md](SECURITY.md)

## Features

- **SRT, VTT, ASS & TXT Engine:** Full UTF-8 parser and serializer preserving Turkish characters (`ÇĞİÖŞÜçğıöşü`), styled ASS headers, and timestamped/plain TXT transcripts.
- **Timing & Cue Editing:** Shift all cues (`±ms`), scale speed, split cues, merge adjacent cues, detect overlaps & high reading speed (CPS), and auto-fix overlaps in one click.
- **Synchronized Local Video Preview:** Load any local MP4/WebM video in the browser with real-time subtitle overlay and 16:9 / 9:16 vertical framing toggle.
- **Batch Subtitle Conversion:** Process multiple `.srt`/`.vtt` files with optional timing shift and overlap fixing into `.srt`, `.vtt`, `.ass`, or `.txt`.
- **Optional Local ASR & FFmpeg Detection:** Detects installed `whisper.cpp` CLI and `ffmpeg` on PATH without bundling GPL binaries or downloading models automatically.
- **Hardened Local Server (`127.0.0.1`):** Zero runtime npm dependencies; validates `Host`, `Origin`, and `Content-Type: application/json`.
- **Bilingual & Dual Theme:** Complete **English** and **Turkish** UI (100% key parity test) and **Dark** / **Light** themes.

## Screenshots

| Cue Editor & Preview (Dark · EN) | Cue Editor & Preview (Light · TR) |
|---|---|
| ![SubtitleForge Dark EN](docs/screenshots/studio-dark-en.png) | ![SubtitleForge Light TR](docs/screenshots/studio-light-tr.png) |

## Quick Start

Requires Node.js 22.6+ (tested on Node.js 26 — zero `npm install` needed!).

```bash
npm start
```
Open `http://127.0.0.1:47870` in your browser.

### Run Tests & Build Package
```bash
npm test
npm run package
```

## License

MIT — see [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
