import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { URL } from "node:url";
import { detectLocalMediaTools } from "../core/asr.ts";
import {
  autoFixOverlaps,
  getSampleCues,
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
  type SubtitleCue,
} from "../core/subtitles.ts";

const MAX_BODY_BYTES = 10 * 1024 * 1024;
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
};

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

async function readJson(req: http.IncomingMessage): Promise<{ data?: Record<string, unknown>; status?: number; error?: string }> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      return { status: 413, error: "Request body exceeds 10 MB limit." };
    }
    chunks.push(Buffer.from(chunk));
  }
  if (size === 0) return { data: {} };
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { status: 400, error: "Expected JSON object." };
    }
    return { data: parsed as Record<string, unknown> };
  } catch {
    return { status: 400, error: "Malformed JSON payload." };
  }
}

export function createSubtitleServer(webDir: string, assetsDir: string): {
  start(host?: string, port?: number): Promise<{ host: string; port: number }>;
  stop(): Promise<void>;
} {
  let allowedHosts = new Set<string>();
  let allowedOrigins = new Set<string>();
  const webRootWithSep = path.resolve(webDir) + path.sep;

  const server = http.createServer(async (req, res) => {
    const hostHdr = (req.headers.host || "").trim().toLowerCase();
    if (hostHdr && !allowedHosts.has(hostHdr)) {
      sendJson(res, 403, { error: "Forbidden Host header." });
      return;
    }
    const originHdr = (req.headers.origin || "").trim().toLowerCase();
    if (originHdr && !allowedOrigins.has(originHdr)) {
      sendJson(res, 403, { error: "Forbidden Origin header." });
      return;
    }

    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const pathname = url.pathname;
    const method = req.method ?? "GET";

    if (pathname === "/api/meta" && method === "GET") {
      sendJson(res, 200, {
        version: "1.0.0",
        tools: detectLocalMediaTools(),
        sampleCues: getSampleCues(),
      });
      return;
    }

    if (pathname.startsWith("/api/") && method === "POST") {
      const ctype = (req.headers["content-type"] || "").toLowerCase();
      if (!ctype.startsWith("application/json")) {
        sendJson(res, 415, { error: "Content-Type must be application/json." });
        return;
      }
      const body = await readJson(req);
      if (body.status) {
        sendJson(res, body.status, { error: body.error });
        return;
      }
      const d = body.data!;

      try {
        if (pathname === "/api/parse") {
          const cues = parseSrtOrVtt(String(d.text ?? ""));
          sendJson(res, 200, { cues, issues: validateCues(cues) });
          return;
        }
        if (pathname === "/api/validate") {
          const cues = (d.cues as SubtitleCue[]) ?? [];
          sendJson(res, 200, { issues: validateCues(cues) });
          return;
        }
        if (pathname === "/api/transform") {
          let cues = (d.cues as SubtitleCue[]) ?? [];
          const op = String(d.op ?? "");
          if (op === "shift") cues = shiftCues(cues, Number(d.deltaMs ?? 0));
          else if (op === "scale") cues = scaleCues(cues, Number(d.factor ?? 1));
          else if (op === "autofix") cues = autoFixOverlaps(cues);
          else if (op === "split") cues = splitCue(cues, String(d.cueId ?? ""));
          else if (op === "merge") cues = mergeWithNextCue(cues, String(d.cueId ?? ""));
          else {
            sendJson(res, 400, { error: `Unknown op '${op}'` });
            return;
          }
          sendJson(res, 200, { cues, issues: validateCues(cues) });
          return;
        }
        if (pathname === "/api/export") {
          const cues = (d.cues as SubtitleCue[]) ?? [];
          const fmt = String(d.format ?? "srt").toLowerCase();
          let output = "";
          if (fmt === "srt") output = serializeSrt(cues);
          else if (fmt === "vtt") output = serializeVtt(cues);
          else if (fmt === "ass") output = serializeAss(cues, d.style as Record<string, unknown> | undefined);
          else if (fmt === "txt") output = serializeTxt(cues, Boolean(d.includeTimestamps));
          else {
            sendJson(res, 400, { error: `Unsupported format '${fmt}'` });
            return;
          }
          sendJson(res, 200, { format: fmt, content: output });
          return;
        }
        if (pathname === "/api/batch") {
          const files = (d.files as Array<{ name: string; content: string }>) ?? [];
          const targetFormat = String(d.format ?? "vtt").toLowerCase();
          const deltaMs = Number(d.deltaMs ?? 0);
          const autoFix = Boolean(d.autoFix);
          const results = files.map((f) => {
            let cues = parseSrtOrVtt(f.content);
            if (deltaMs !== 0) cues = shiftCues(cues, deltaMs);
            if (autoFix) cues = autoFixOverlaps(cues);
            const content =
              targetFormat === "vtt"
                ? serializeVtt(cues)
                : targetFormat === "ass"
                  ? serializeAss(cues)
                  : targetFormat === "txt"
                    ? serializeTxt(cues, false)
                    : serializeSrt(cues);
            const stem = path.basename(f.name, path.extname(f.name));
            return {
              filename: `${stem}.${targetFormat}`,
              cueCount: cues.length,
              issues: validateCues(cues).length,
              content,
            };
          });
          sendJson(res, 200, { results });
          return;
        }
        sendJson(res, 404, { error: "API endpoint not found." });
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    if ((pathname === "/logo.svg" || pathname === "/icon.svg") && method === "GET") {
      const asset = path.join(assetsDir, pathname.slice(1));
      if (fs.existsSync(asset)) {
        res.writeHead(200, { "Content-Type": "image/svg+xml" });
        fs.createReadStream(asset).pipe(res);
        return;
      }
    }

    if (method === "GET") {
      const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
      const candidate = path.resolve(webDir, rel);
      if (candidate.startsWith(webRootWithSep) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        const ext = path.extname(candidate).toLowerCase();
        res.writeHead(200, { "Content-Type": MIME[ext] ?? "application/octet-stream" });
        fs.createReadStream(candidate).pipe(res);
        return;
      }
    }

    sendJson(res, 404, { error: "Not found" });
  });

  return {
    start(host = "127.0.0.1", port = 47870) {
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => {
          server.off("error", reject);
          const addr = server.address();
          const actualPort = typeof addr === "object" && addr ? addr.port : port;
          allowedHosts = new Set([`127.0.0.1:${actualPort}`, `localhost:${actualPort}`]);
          allowedOrigins = new Set([`http://127.0.0.1:${actualPort}`, `http://localhost:${actualPort}`]);
          resolve({ host, port: actualPort });
        });
      });
    },
    stop() {
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
