# Changelog

## [1.1.0] - 2026-12-23

### Added
- Waveform timeline: WAV from 8 to 64 bit (also RF64 and files with a broken length), other files through the browser.
- Dragging of lines and edges with snapping to speech, by mouse and keyboard; "Fit line to speech".
- Quality check with twelve rules, four profiles and own limits; repair with one click.
- Dictionary with preview, whole words, Turkish letters, regular expressions, import and export.
- Recognition of UTF-8, UTF-16 and Windows-1254, reading again with another encoding, export in all of them.
- Reading of ASS and SBV, writing of SBV.
- Undo and redo, saving in the browser, a warning if a second tab has other work.
- Download of many files as one ZIP; a broken file no longer stops the others.
- Time fields are wide enough for the fixed-width fonts of Linux.
- Type check, 105 tests, 14 checks in a real browser, a package with the same bytes on every build.

### Changed
- The core was written anew and is shared: server and page run the same modules.
- The list draws only visible rows; 20,000 lines are possible.
- Needs Node.js 22.18 or newer (was 22.6).

### Fixed
- The page is no longer told where whisper.cpp and FFmpeg lie on the computer, only whether they are there.
- Letters that an encoding lacks are reported instead of lost.
- Requests that another website sends without an `Origin` header are refused as well.
- Typing in a file with 20,000 lines no longer waits for the timeline to draw every line.

## [1.0.0] - 2026-12-23
- First version: SRT and VTT, shift, split, merge, overlap repair, preview, batch conversion, English and Turkish.
