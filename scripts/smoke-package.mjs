import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = process.cwd();
const zipPath = path.join(root, "releases", "v1.0.0", "SubtitleForge-v1.0.0-portable.zip");
assert.ok(fs.existsSync(zipPath), `Missing zip: ${zipPath}`);

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "subtitleforge-smoke-"));
try {
  if (process.platform === "win32") {
    execFileSync("powershell.exe", [
      "-NoProfile",
      "-Command",
      `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory('${zipPath}', '${tmpDir}')`,
    ]);
  } else {
    execFileSync("unzip", ["-q", zipPath, "-d", tmpDir]);
  }

  const proc = spawn(process.execPath, [path.join(tmpDir, "src", "server", "index.ts")], {
    cwd: tmpDir,
    env: { ...process.env, SUBTITLEFORGE_HOST: "127.0.0.1", SUBTITLEFORGE_PORT: "47879" },
    stdio: "ignore",
  });

  try {
    let ok = false;
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 150));
      try {
        const res = await fetch("http://127.0.0.1:47879/api/meta");
        if (res.status === 200) {
          const data = await res.json();
          assert.equal(data.version, "1.0.0");
          assert.ok(data.sampleCues.length >= 4);
          ok = true;
          break;
        }
      } catch {
        // retry
      }
    }
    assert.ok(ok, "Unpacked SubtitleForge package failed to start");

    const evil = await fetch("http://127.0.0.1:47879/api/parse", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
      body: "{}",
    });
    assert.equal(evil.status, 403);
    console.log("SMOKE PASS: SubtitleForge portable zip starts from empty folder, serves /api/meta, and refuses foreign Origin.");
  } finally {
    proc.kill();
    await new Promise((r) => setTimeout(r, 200));
  }
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}
