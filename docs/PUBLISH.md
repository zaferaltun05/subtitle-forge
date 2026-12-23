# Publishing

Nothing has been published. This page prepares it for the owner of the repository.

- **Name:** `subtitleforge`
- **Description (EN):** Offline subtitle studio: waveform timeline with snapping, broadcast checks with repair, dictionary replace, SRT, VTT, ASS and SBV.
- **Description (TR):** Çevrimdışı altyazı stüdyosu: mıknatıslı dalga formu, onarımlı yayın denetimi, sözlükle değiştirme, SRT, VTT, ASS ve SBV.
- **Topics:** `subtitles` `srt` `webvtt` `ass` `waveform` `captions` `quality-control` `typescript` `local-first` `zero-dependency`

## Before the first release

1. An independent review of version 1.1.0 in `docs/REVIEW.md`.
2. `npm ci`, `npm run typecheck`, `npm test`, `npm run test:ui`, `npm run package`, `npm run smoke`.
3. After the push: wait for the CI, which will be the first run on Linux and on Node.js 22 and 24.
4. Turn on private vulnerability reporting; `SECURITY.md` refers to it.
5. Attach the ZIP and `SHA256SUMS.txt` from `releases/v1.1.0/`.
