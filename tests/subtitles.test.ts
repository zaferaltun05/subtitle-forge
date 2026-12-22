import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  autoFixOverlaps,
  mergeWithNextCue,
  parseSrtOrVtt,
  scaleCues,
  serializeAss,
  serializeSrt,
  serializeTxt,
  serializeVtt,
  shiftCues,
  splitCue,
  validateCues,
} from "../src/core/subtitles.ts";
import { createSubtitleServer } from "../src/server/httpServer.ts";

describe("SubtitleForge core SRT/VTT/ASS/timing engine", () => {
  it("parses and round-trips SRT and WebVTT with Turkish characters", () => {
    const srt = "1\n00:00:01,250 --> 00:00:03,750\nMerhaba dünya: ÇĞİÖŞÜçğıöşü\n\n2\n00:00:04,000 --> 00:00:06,500\nİkinci satır\n";
    const cues = parseSrtOrVtt(srt);
    assert.equal(cues.length, 2);
    assert.equal(cues[0]!.startMs, 1250);
    assert.equal(cues[0]!.text, "Merhaba dünya: ÇĞİÖŞÜçğıöşü");

    const vtt = serializeVtt(cues);
    assert.ok(vtt.startsWith("WEBVTT"));
    const reparsed = parseSrtOrVtt(vtt);
    assert.equal(reparsed.length, 2);
    assert.equal(reparsed[1]!.endMs, 6500);

    const ass = serializeAss(cues);
    assert.ok(ass.includes("[V4+ Styles]") && ass.includes("Dialogue: 0,0:00:01.25,0:00:03.75"));
    assert.ok(serializeTxt(cues, true).includes("[00:00:01.250]"));
  });

  it("shifts, scales, splits, merges, validates, and auto-fixes overlapping cues", () => {
    const overlapping = [
      { id: "1", startMs: 1000, endMs: 3500, text: "First subtitle line here" },
      { id: "2", startMs: 2500, endMs: 4500, text: "Second overlapping cue" },
    ];
    assert.ok(validateCues(overlapping).some((i) => i.kind === "overlap"));

    const fixed = autoFixOverlaps(overlapping, 40);
    assert.equal(validateCues(fixed).filter((i) => i.kind === "overlap").length, 0);

    const shifted = shiftCues(fixed, 500);
    assert.equal(shifted[0]!.startMs, 1500);

    const scaled = scaleCues(fixed, 2.0);
    assert.equal(scaled[0]!.startMs, 2000);

    const split = splitCue(fixed, fixed[0]!.id);
    assert.equal(split.length, 3);

    const merged = mergeWithNextCue(split, split[0]!.id);
    assert.equal(merged.length, 2);
  });

  it("has 100% EN/TR locale key parity", () => {
    const en = JSON.parse(fs.readFileSync(path.resolve("src/web/locales/en.json"), "utf8"));
    const tr = JSON.parse(fs.readFileSync(path.resolve("src/web/locales/tr.json"), "utf8"));
    assert.deepEqual(Object.keys(en).sort(), Object.keys(tr).sort());
  });
});

describe("SubtitleForge HTTP server security & batch API", () => {
  it("enforces Host/Origin/Content-Type and converts batch subtitles", async () => {
    const srv = createSubtitleServer(path.resolve("src/web"), path.resolve("assets"));
    const { host, port } = await srv.start("127.0.0.1", 0);
    const base = `http://${host}:${port}`;
    try {
      const evil = await fetch(`${base}/api/parse`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
        body: JSON.stringify({ text: "" }),
      });
      assert.equal(evil.status, 403);

      const badType = await fetch(`${base}/api/parse`, {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: "{}",
      });
      assert.equal(badType.status, 415);

      const batch = await fetch(`${base}/api/batch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format: "vtt",
          deltaMs: 250,
          autoFix: true,
          files: [{ name: "ep1.srt", content: serializeSrt([{ id: "1", startMs: 1000, endMs: 2000, text: "Test" }]) }],
        }),
      });
      assert.equal(batch.status, 200);
      const data = (await batch.json()) as { results: Array<{ filename: string; content: string }> };
      assert.equal(data.results[0]!.filename, "ep1.vtt");
      assert.ok(data.results[0]!.content.includes("00:00:01.250"));
    } finally {
      await srv.stop();
    }
  });
});
