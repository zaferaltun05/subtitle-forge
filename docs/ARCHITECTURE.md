# SubtitleForge — System Architecture

- `src/core/subtitles.ts`: Pure TypeScript SRT/VTT parser, SRT/VTT/ASS/TXT serializers, shift/scale/split/merge/auto-fix timing transforms, and CPS/overlap validator.
- `src/core/asr.ts`: PATH detector for optional external `whisper.cpp` CLI and `ffmpeg` binaries.
- `src/server/httpServer.ts`: Zero-dependency `127.0.0.1` HTTP server with `Host`, `Origin`, `Content-Type`, and static-root security guards.
- `src/web/`: Cinema Timecode Desk UI with synchronized `<video>` subtitle overlay, 16:9 / 9:16 toggle, batch converter, EN/TR, Dark/Light themes.
