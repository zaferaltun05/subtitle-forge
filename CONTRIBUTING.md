# Contributing

1. `npm ci`, then `npm run typecheck`, `npm test` and `npm run test:ui` before every pull request.
2. The program has no dependencies. Please keep it that way; tools for development are fine.
3. Rules for subtitles belong in `src/core/`. These modules use neither Node.js nor the page, because both run them.
   Write only TypeScript whose types can be removed (no `enum`, no parameter properties).
4. Errors for users are a `Problem` with a key. Every key needs a text in `src/web/locales/en.json` **and** `tr.json`; a
   test compares them.
5. A fixed bug gets a test that failed before.
6. New limits in a profile need a source in the README. Without one, call them a suggestion.
7. After a visible change run `npm run test:ui -- --screenshots` and look at the pictures.
