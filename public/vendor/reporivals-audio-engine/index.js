// Vendored from github.com/anmxlarxra1/reporivals-audio-engine (src/audio-engine/index.ts),
// commit 4ff558b5219c7da403eb60f78d20bfebdc05af8c, converted from TypeScript with node:module stripTypeScriptTypes.
// Not modified otherwise. See ./SOURCE.md.
import { AudioEngine, DIALOGUES } from "./AudioEngine.js";
export const audioEngine = new AudioEngine();
export { AudioEngine, DIALOGUES };
export { SFX_NAMES } from "./soundEffects.js";
export { DEFAULT_PROFILES } from "./speech.js";
export default audioEngine;


//# sourceURL=index.ts