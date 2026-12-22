# SubtitleForge — Known Limitations

1. **Optional Local ASR & Burn-In:** `whisper.cpp` GGML models and `FFmpeg` are intentionally not bundled inside the MIT portable zip. If they are not installed on PATH, the **Local ASR & FFmpeg** tab honestly shows `not_installed`; all subtitle editing, timing, video preview, and SRT/VTT/ASS/TXT export features work fully offline without them.
2. **Node.js Version:** Native TypeScript execution requires Node.js 22.6+ (tested on Node.js 26).
