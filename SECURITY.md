# Security

Please report problems privately with "Report a vulnerability" on the Security tab of the repository, not in an issue.

## What is protected, and how

- **Other computers:** the server listens only on `127.0.0.1`.
- **Other websites:** `Host` must be the own address (against DNS rebinding). A foreign `Origin` or `Sec-Fetch-Site` gets
  403. `POST` needs `application/json`, so a plain form cannot send anything. There are no CORS headers.
- **Files of the computer:** only a fixed list of files, made at the start, can be fetched. No address is turned into a path.
- **Content of subtitle files:** text is put into the page as text, never as HTML. The Content Security Policy allows no
  inline scripts, no `eval` and no other hosts.
- **Too much work:** 10 MB per file, 100 files, 20,000 lines, 5,000 characters per line, 15 MB per request (45 MB for many
  files). Regular expressions run in a separate thread that is stopped after three seconds, at most four at once.
- **Names in the ZIP:** folders, reserved names and control characters are removed; equal names get a number.

The server writes no files and starts no programs, except opening the browser at the start. For the help page it looks for
FFmpeg and whisper.cpp in `PATH` and tells the page only whether they are there.

## What is not protected

Other programs of the same user can use the server while it runs. It has no password; it also has no data to give away.
Your work lies unencrypted in the storage of your browser.
