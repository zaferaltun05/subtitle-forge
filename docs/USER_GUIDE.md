# User guide

## First steps

1. Start SubtitleForge and choose **Try an example** to look around. Its sound is artificial.
2. **Open subtitles** (SRT, VTT, ASS, SBV) or add lines with **+ Line**. You can also drop files on the window.
3. **Open video or sound.** The waveform appears below; shaded parts are speech.

Your work is saved in this browser. Media files are not saved; open them again after a reload.

## Timing

Drag a line to move it, or its edges to change start and end. With **Snap to speech** edges jump to the nearest border of
speech. Hold **Alt** to switch that off for a moment; **Esc** cancels. Lines stop at their neighbours.
**Fit line to speech** sets both edges at once.

**Shift all** moves every line by milliseconds; negative numbers move them earlier. **Frame rate** converts times if a
subtitle runs away more and more, for example from 23.976 to 25.

| Key | Action |
|---|---|
| Space, Ctrl+Space while typing | Play or pause |
| Ctrl+Z, Ctrl+Y | Undo, redo |
| Alt+↑, Alt+↓ | Previous, next line |
| Ctrl+Enter | New line at the playhead |
| Ctrl+Shift+S | Split at the cursor and the playhead |
| Ctrl+M | Merge with the next line |
| Timeline: ←, → | Move the line by one frame |
| Timeline: Shift or Ctrl with ←, → | Move its end or its start |
| Timeline: S, +, − | Fit to speech, zoom |

## Check and repair

Choose the rules and the frame rate of your video. ✕ is an error, ▲ a warning. Click an entry to go to its line. Under
**Limits** you can enter your own numbers; 0 turns a rule off.

**Repair** changes times and line breaks, never words. If lines are so dense that there is no room for more reading time,
the warning stays: shorten the text yourself.

## Dictionary

Add rules or import a text file:

```text
# comment
yanlız => yalnız
/colou?r/ => color
/\bnetflix\b/c => Netflix
```

Plain entries match whole words. `/…/` is a regular expression (JavaScript), and `c` at its end makes capital letters
count. **Preview** shows every change before **Replace all**. With **Turkish letters**, `i` belongs to `İ` and `ı` to `I`.

## Encodings

If the letters look wrong, choose another encoding above the list; the file is read again. This is needed most often for
old Turkish files. For export UTF-8 is right almost everywhere; some old players want Windows-1254.

## Many files

Choose files, format, encoding and what should happen, then **Convert**. Your originals are not changed. The table shows
the problems before and after, and the reason if a file could not be read.

## Style and vertical video

The style is used for the preview and for ASS. The button in the preview switches between 16:9 and 9:16.
To burn an ASS file into a video, use FFmpeg; the help page shows the command.

## If something does not work

- **No waveform:** the browser cannot decode the sound. Make a WAV with FFmpeg; the command is on the help page.
- **"Port … is used by another program":** set `SUBTITLEFORGE_PORT` to another number.
