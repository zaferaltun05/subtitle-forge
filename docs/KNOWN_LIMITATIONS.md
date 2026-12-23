# Known limitations

**By design**

- Speech is found by loudness. Music and noise with pauses count as speech, and constant music hides it.
- No speech recognition and no burning into video. The help page shows commands for whisper.cpp and FFmpeg.
- The profiles check numbers, not whole style guides (no shot changes, italics, or wording). The BBC numbers come from
  secondary sources and the YouTube numbers are a suggestion; see the README.
- Waveforms of files other than WAV depend on the decoders of the browser and end at 500 MB.
- ASS: the text, times, place tags and first style are kept. Other styles, drawings and effects are not; a warning says so.
- Windows-1254 is a guess whenever a file is not UTF-8 or UTF-16. Other old encodings, such as Cyrillic, are not supported.
- At most 20,000 lines and 10 MB per file.

**Not tested**

- macOS and Linux, Firefox and Safari. The start file for them exists but was never run there.
- Node.js versions other than 26.12. The needed functions exist from 22.18 on; the CI workflow is meant to check 22 and 24,
  but has not run yet, because the project was never pushed.
- Real programmes from a broadcaster and screen readers. Very long WAV files were only tested with generated data.
