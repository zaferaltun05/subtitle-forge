import { execFileSync } from "node:child_process";

export interface LocalToolStatus {
  name: string;
  installed: boolean;
  path: string | null;
  license: string;
  note: string;
}

function findOnPath(binary: string): string | null {
  try {
    const cmd = process.platform === "win32" ? "where" : "which";
    const out = execFileSync(cmd, [binary], { encoding: "utf8", timeout: 2000, windowsHide: true });
    const first = out.trim().split(/\r?\n/)[0]?.trim();
    return first || null;
  } catch {
    return null;
  }
}

export function detectLocalMediaTools(): LocalToolStatus[] {
  const ffmpeg = findOnPath("ffmpeg");
  const whisper = findOnPath("whisper-cli") || findOnPath("whisper");
  return [
    {
      name: "FFmpeg (Optional Burn-In / Audio Extraction)",
      installed: Boolean(ffmpeg),
      path: ffmpeg,
      license: "External system binary (not bundled)",
      note: ffmpeg
        ? "Detected on PATH. Available for external hardsub/audio workflows."
        : "Not found on PATH. Subtitle editing, timing, preview, and SRT/VTT/ASS/TXT export work fully without FFmpeg.",
    },
    {
      name: "whisper.cpp CLI (Optional Local ASR)",
      installed: Boolean(whisper),
      path: whisper,
      license: "MIT (whisper.cpp + OpenAI Whisper GGML models)",
      note: whisper
        ? "Detected on PATH. Local offline transcription available."
        : "Not installed. Install whisper.cpp CLI and a GGML model locally to enable automatic speech recognition.",
    },
  ];
}
