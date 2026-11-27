# RepoRivals audio engine (vendored)

- Source: https://github.com/anmxlarxra1/reporivals-audio-engine, folder `src/audio-engine/`
- Commit: 4ff558b5219c7da403eb60f78d20bfebdc05af8c
- What it is: battle sound effects and a music loop synthesised with the Web Audio API, and an announcer plus two warrior voices through the browser's Speech Synthesis API. No network access, no storage, no dependencies.
- Changes: converted from TypeScript to JavaScript with Node's built-in `module.stripTypeScriptTypes` (types removed, `.js` added to relative imports). The logic is unchanged.
- Used by: `public/game/sound.js`, which maps Commit Clash fight events to the engine's events.

**License:** the source repository has no license file. Until its author grants permission or adds a license, this code may not be redistributed. Confirm permission before publishing it.
