# Architecture

```text
browser                                         Node.js, 127.0.0.1 only
┌───────────────────────────────┐               ┌──────────────────────────────┐
│ app.js  state, actions        │   JSON POST   │ http.ts   checks, files, API │
│ timeline.js  canvas, dragging │ ────────────► │ replacer.ts  worker thread   │
│ list.js  visible rows only    │               │ zip.ts  tools.ts  index.ts   │
└──────────────┬────────────────┘               └──────────────┬───────────────┘
               └───────────────► src/core/*.ts ◄───────────────┘
```

## One core, two places

`src/core/` is plain TypeScript without Node.js or DOM. The server imports it. The page loads the same files from
`/core/*.ts`; the server only removes the types (`module.stripTypeScriptTypes`). There is no build step and no second
version of a rule: what the page shows while dragging is what a batch run does.

| Module | Job |
|---|---|
| `cues.ts` | The line (`id`, `startMs`, `endMs`, `text`), checking unknown data, shift, scale, split, merge, dragging with snapping, undo |
| `formats.ts` | Reading and writing. Tolerant when reading, strict when writing; skipped parts come back as warnings |
| `encoding.ts` | Byte order mark → UTF-16 by its zero bytes → valid UTF-8 → Windows-1254. Says whether the answer is `certain` |
| `qc.ts` | Profiles, `lint` and `repair` |
| `replace.ts` | Dictionary rules, Turkish letters, `wrong => right` files |
| `wave.ts` | WAV header and samples, loudness in 10 ms steps, borders of speech |
| `problem.ts` | An error with a key and values, translated by the page |

## Decisions

- **Times are whole milliseconds.** The gap in frames is rounded down, so rounding never counts as a mistake.
- **Repair** first fixes texts, then times. It works for each place on the screen separately, so a sign at the top may
  overlap with dialogue. It never changes words, and a second run changes nothing; both are tested with random files.
- **WAV is read in pieces of 4 MB** from the file object, so memory does not grow with its length (up to 12 hours).
  Everything else goes through `decodeAudioData`, which needs the whole file; hence the limit of 500 MB.
- **Speech is loudness.** The threshold adapts to the quiet and loud parts of the recording. If both are too similar, no
  borders are offered instead of wrong ones.
- **The server has no state.** Every request brings its data. Requests at the same time cannot disturb each other, and
  nothing is lost when it stops.
- **Regular expressions** can take forever and cannot be interrupted in JavaScript. Therefore they run in a worker that is
  ended after three seconds.
- **The list is virtual.** Only visible rows are in the page, so 20,000 lines stay quick.
- **Two tabs:** if another tab saves, this one stops saving and asks, instead of overwriting.

## API

All answers are JSON. Errors look like `{"error": "badRegex", "params": {"number": 1}}`.

| Address | Job |
|---|---|
| `GET /api/meta` | Version, limits, whether FFmpeg and whisper.cpp are in `PATH` |
| `POST /api/parse` | Bytes (base64) → lines, format, encoding, warnings |
| `POST /api/export` | Lines → bytes in a format and encoding |
| `POST /api/replace` | Lines and rules → changed lines and hits |
| `POST /api/batch` | Many files → result or error for each, and a ZIP |

Status: 400 invalid data, 403 foreign site, 404, 405, 413 too large, 415 not JSON.

## Tests

`npm test` covers the core and a real server on a free port. `scripts/ui-check.mjs` uses the page in a real Chrome or Edge
and also looks for clipped, unreadable or untranslated text in 5 views × 2 languages × 2 themes × 4 window sizes.
`scripts/smoke-package.mjs` unpacks the finished ZIP and uses it.
