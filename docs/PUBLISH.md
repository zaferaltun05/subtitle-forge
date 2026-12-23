# Publishing

- **Repository:** [subtitle-forge](https://github.com/zaferaltun05/subtitle-forge)
- **Description (EN):** Offline subtitle studio: waveform timeline with snapping, broadcast checks with repair, dictionary replace, SRT, VTT, ASS and SBV.
- **Description (TR):** Çevrimdışı altyazı stüdyosu: mıknatıslı dalga formu, onarımlı yayın denetimi, sözlükle değiştirme, SRT, VTT, ASS ve SBV.
- **Topics:** `subtitles` `srt` `webvtt` `ass` `waveform` `captions` `quality-control` `typescript` `local-first` `zero-dependency`

## Making a release

1. `npm ci`, `npm run typecheck`, `npm test`, `npm run test:ui`, `npm run package`, `npm run smoke`
2. Push to `main` and wait until the GitHub Actions run is green.
3. Create the tag and the release, and attach the ZIP and `SHA256SUMS.txt` from `releases/v<version>/`.
