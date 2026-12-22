export interface SubtitleCue {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
}

export interface CueValidationIssue {
  cueId: string;
  index: number;
  kind: "negative_duration" | "overlap" | "high_cps" | "empty_text";
  message: string;
}

export interface AssStyleOptions {
  fontName: string;
  fontSize: number;
  primaryColor: string; // #RRGGBB
  outlineColor: string; // #RRGGBB
  outlinePx: number;
  marginV: number;
  playResX: number;
  playResY: number;
}

export function formatTimecode(ms: number, separator: "," | "." = ","): string {
  const safe = Math.max(0, Math.round(ms));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const millis = safe % 1000;
  return (
    String(hours).padStart(2, "0") +
    ":" +
    String(minutes).padStart(2, "0") +
    ":" +
    String(seconds).padStart(2, "0") +
    separator +
    String(millis).padStart(3, "0")
  );
}

export function parseTimecode(tc: string): number {
  const cleaned = tc.trim();
  const match = /^(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{1,3})$/.exec(cleaned);
  if (!match) {
    throw new Error(`Invalid timecode: '${tc}'`);
  }
  const h = Number(match[1] ?? "0");
  const m = Number(match[2]);
  const s = Number(match[3]);
  const ms = Number(match[4]!.padEnd(3, "0"));
  return h * 3_600_000 + m * 60_000 + s * 1000 + ms;
}

export function parseSrtOrVtt(raw: string): SubtitleCue[] {
  const normalized = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];
  let seq = 1;

  for (const block of blocks) {
    const lines = block.split("\n").map((l) => l.trimEnd());
    if (lines.length === 0) continue;
    const first = lines[0]?.trim() ?? "";
    if (!first || first.startsWith("WEBVTT") || first.startsWith("NOTE")) continue;

    let arrowIdx = lines.findIndex((l) => l.includes("-->"));
    if (arrowIdx < 0) continue;

    const arrowLine = lines[arrowIdx]!;
    const [leftRaw, rightRaw] = arrowLine.split("-->");
    if (!leftRaw || !rightRaw) continue;
    const endToken = rightRaw.trim().split(/\s+/)[0] ?? "";

    const startMs = parseTimecode(leftRaw.trim());
    const endMs = parseTimecode(endToken);
    const text = lines.slice(arrowIdx + 1).join("\n").trim();

    cues.push({
      id: `cue-${seq++}`,
      startMs,
      endMs,
      text,
    });
  }
  return cues;
}

export function serializeSrt(cues: SubtitleCue[]): string {
  return cues
    .map(
      (c, i) =>
        `${i + 1}\n${formatTimecode(c.startMs, ",")} --> ${formatTimecode(c.endMs, ",")}\n${c.text.trim()}`
    )
    .join("\n\n") + (cues.length > 0 ? "\n" : "");
}

export function serializeVtt(cues: SubtitleCue[]): string {
  const body = cues
    .map(
      (c, i) =>
        `${i + 1}\n${formatTimecode(c.startMs, ".")} --> ${formatTimecode(c.endMs, ".")}\n${c.text.trim()}`
    )
    .join("\n\n");
  return `WEBVTT\n\n${body}${cues.length > 0 ? "\n" : ""}`;
}

export function serializeTxt(cues: SubtitleCue[], includeTimestamps = false): string {
  return cues
    .map((c) =>
      includeTimestamps
        ? `[${formatTimecode(c.startMs, ".")}] ${c.text.replace(/\n/g, " ").trim()}`
        : c.text.replace(/\n/g, " ").trim()
    )
    .join("\n") + (cues.length > 0 ? "\n" : "");
}

function hexToAssColor(hex: string): string {
  const clean = hex.replace("#", "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return "&H00FFFFFF";
  const r = clean.slice(0, 2);
  const g = clean.slice(2, 4);
  const b = clean.slice(4, 6);
  return `&H00${b}${g}${r}`.toUpperCase();
}

function formatAssTime(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const h = Math.floor(safe / 3_600_000);
  const m = Math.floor((safe % 3_600_000) / 60_000);
  const s = Math.floor((safe % 60_000) / 1000);
  const cs = Math.floor((safe % 1000) / 10);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

export function serializeAss(cues: SubtitleCue[], style?: Partial<AssStyleOptions>): string {
  const s: AssStyleOptions = {
    fontName: style?.fontName || "Segoe UI",
    fontSize: style?.fontSize ?? 48,
    primaryColor: style?.primaryColor || "#FFFFFF",
    outlineColor: style?.outlineColor || "#0B0D12",
    outlinePx: style?.outlinePx ?? 3,
    marginV: style?.marginV ?? 48,
    playResX: style?.playResX ?? 1920,
    playResY: style?.playResY ?? 1080,
  };
  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${s.playResX}`,
    `PlayResY: ${s.playResY}`,
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Default,${s.fontName},${s.fontSize},${hexToAssColor(s.primaryColor)},&H000000FF,${hexToAssColor(s.outlineColor)},&H80000000,-1,0,0,0,100,100,0,0,1,${s.outlinePx},1,2,40,40,${s.marginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];
  const events = cues.map((c) => {
    const escaped = c.text.trim().replace(/\n/g, "\\N");
    return `Dialogue: 0,${formatAssTime(c.startMs)},${formatAssTime(c.endMs)},Default,,0,0,0,,${escaped}`;
  });
  return [...header, ...events].join("\n") + "\n";
}

export function shiftCues(cues: SubtitleCue[], deltaMs: number): SubtitleCue[] {
  return cues.map((c) => {
    const duration = Math.max(0, c.endMs - c.startMs);
    const startMs = Math.max(0, Math.round(c.startMs + deltaMs));
    return { ...c, startMs, endMs: startMs + duration };
  });
}

export function scaleCues(cues: SubtitleCue[], factor: number): SubtitleCue[] {
  if (!Number.isFinite(factor) || factor <= 0.1 || factor > 10) {
    throw new Error("Time scale factor must be between 0.1 and 10.");
  }
  return cues.map((c) => ({
    ...c,
    startMs: Math.round(c.startMs * factor),
    endMs: Math.round(c.endMs * factor),
  }));
}

export function validateCues(cues: SubtitleCue[], maxCps = 22): CueValidationIssue[] {
  const issues: CueValidationIssue[] = [];
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i]!;
    if (!c.text.trim()) {
      issues.push({ cueId: c.id, index: i, kind: "empty_text", message: `Cue #${i + 1} has empty text.` });
    }
    if (c.endMs <= c.startMs) {
      issues.push({
        cueId: c.id,
        index: i,
        kind: "negative_duration",
        message: `Cue #${i + 1} end time must be after start time.`,
      });
    } else {
      const durSec = (c.endMs - c.startMs) / 1000;
      const cps = c.text.replace(/\s+/g, " ").trim().length / durSec;
      if (cps > maxCps) {
        issues.push({
          cueId: c.id,
          index: i,
          kind: "high_cps",
          message: `Cue #${i + 1} reading speed is ${cps.toFixed(1)} chars/s (> ${maxCps}).`,
        });
      }
    }
    if (i > 0 && c.startMs < cues[i - 1]!.endMs) {
      issues.push({
        cueId: c.id,
        index: i,
        kind: "overlap",
        message: `Cue #${i + 1} overlaps with Cue #${i}.`,
      });
    }
  }
  return issues;
}

export function autoFixOverlaps(cues: SubtitleCue[], minGapMs = 40): SubtitleCue[] {
  const sorted = [...cues].sort((a, b) => a.startMs - b.startMs).map((c) => ({ ...c }));
  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i]!;
    if (cur.endMs <= cur.startMs) {
      cur.endMs = cur.startMs + 1000;
    }
    if (i > 0) {
      const prev = sorted[i - 1]!;
      if (cur.startMs < prev.endMs + minGapMs) {
        const midpoint = Math.floor((prev.endMs + cur.startMs) / 2);
        const newPrevEnd = Math.max(prev.startMs + 200, Math.min(prev.endMs, midpoint));
        prev.endMs = newPrevEnd;
        cur.startMs = Math.max(cur.startMs, prev.endMs + minGapMs);
        if (cur.endMs <= cur.startMs + 200) {
          cur.endMs = cur.startMs + 500;
        }
      }
    }
  }
  return sorted;
}

export function splitCue(cues: SubtitleCue[], cueId: string): SubtitleCue[] {
  const idx = cues.findIndex((c) => c.id === cueId);
  if (idx < 0) return cues;
  const target = cues[idx]!;
  const midTime = Math.floor((target.startMs + target.endMs) / 2);
  const words = target.text.trim().split(/\s+/);
  const splitAt = Math.max(1, Math.floor(words.length / 2));
  const firstText = words.slice(0, splitAt).join(" ");
  const secondText = words.slice(splitAt).join(" ") || firstText;

  const first: SubtitleCue = { id: `${target.id}a`, startMs: target.startMs, endMs: midTime, text: firstText };
  const second: SubtitleCue = { id: `${target.id}b`, startMs: midTime + 20, endMs: Math.max(midTime + 200, target.endMs), text: secondText };
  return [...cues.slice(0, idx), first, second, ...cues.slice(idx + 1)];
}

export function mergeWithNextCue(cues: SubtitleCue[], cueId: string): SubtitleCue[] {
  const idx = cues.findIndex((c) => c.id === cueId);
  if (idx < 0 || idx >= cues.length - 1) return cues;
  const a = cues[idx]!;
  const b = cues[idx + 1]!;
  const merged: SubtitleCue = {
    id: a.id,
    startMs: Math.min(a.startMs, b.startMs),
    endMs: Math.max(a.endMs, b.endMs),
    text: `${a.text.trim()}\n${b.text.trim()}`,
  };
  return [...cues.slice(0, idx), merged, ...cues.slice(idx + 2)];
}

export function getSampleCues(): SubtitleCue[] {
  return [
    { id: "cue-1", startMs: 400, endMs: 2800, text: "Welcome to SubtitleForge — offline caption studio." },
    { id: "cue-2", startMs: 2950, endMs: 5600, text: "Edit SRT, VTT, and styled ASS cues with instant preview." },
    { id: "cue-3", startMs: 5800, endMs: 8500, text: "Türkçe karakterler (ÇĞİÖŞÜçğıöşü) tam olarak korunur." },
    { id: "cue-4", startMs: 8700, endMs: 11200, text: "Shift timings, fix overlaps, and batch convert locally." },
  ];
}
