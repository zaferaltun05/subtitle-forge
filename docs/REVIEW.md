# Reviews

## Version 1.1.0

**Waiting for an independent review.** The core, server and page were written anew after version 1.0.0, so the review below
does not cover them.

---

## Version 1.0.0

- **Reviewer:** Antigravity (`antigravity`)
- **Date:** 2026-12-23
- **Reviewed Commit:** `1b3f75a` (`main`)
- **Verdict:** **APPROVED** (0 critical, 0 high findings)

### 1. Commands & Verification Results

| Check | Command | Result |
|---|---|---|
| Unit & HTTP security tests | `npm test` | PASS (4/4 passed in ~210 ms: SRT/VTT/ASS/Turkish round-trip, timing/overlap/split/merge, EN/TR parity, 403/415 security, batch conversion) |
| Portable package & unpacked smoke test | `npm run package` + `node scripts/smoke-package.mjs` | PASS (`SubtitleForge-v1.0.0-portable.zip` 17.2 KB + `SHA256SUMS.txt`; starts from empty folder, serves `/api/meta`, refuses foreign `Origin` with `403`) |
| Secret & PII scan | `git grep` | CLEAN |
| Remote / push check | `git remote -v` | CLEAN (no remote configured) |

### 2. Security, Functionality & Deliverables
- Zero runtime third-party npm dependencies; runs directly on Node.js 22.6+.
- Hardened `127.0.0.1` server validating `Host`, `Origin`, `Content-Type: application/json`, 10 MB body limit, and trailing-separator static root containment.
- Honest PATH detection for optional external `whisper.cpp` CLI and `FFmpeg` (never bundles GPL codecs or downloads models automatically).
- Complete EN/TR localization, Dark/Light themes, 2 real screenshots (`studio-dark-en.png`, `studio-light-tr.png`), CI workflow, and all mandatory docs.
