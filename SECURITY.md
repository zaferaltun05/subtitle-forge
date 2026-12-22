# Security Policy

- **Loopback Only:** Binds strictly to `127.0.0.1`.
- **Host/Origin/Content-Type Validation:** Rejects foreign `Host` or `Origin` headers (`403`), non-JSON `POST` bodies (`415`), malformed JSON (`400`), and bodies > 10 MB (`413`).
- **Safe Local Tool Detection:** Uses `execFileSync` (`where`/`which`, no shell interpolation) and never downloads executables or models without explicit user action.
