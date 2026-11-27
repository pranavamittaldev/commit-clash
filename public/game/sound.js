// Sound for Commit Clash, played through the RepoRivals audio engine
// (public/vendor/reporivals-audio-engine): synthesized sound effects, a battle
// music loop, and spoken lines for an announcer and the two fighters.
//
// cueFor() is the whole mapping, pure and testable: one fight event in, a list
// of things to play out. The Sound class plays them, honours the on/off switch
// (remembered between visits) and only starts audio after a click, as browsers
// require.

const SPEAKER = { a: 'warriorA', b: 'warriorB' };
const PART = { shield: 'shield', helmet: 'helmet', gauntlets: 'gauntlets', mask: 'mask' };
const FINAL = new Set(['ko', 'decision', 'draw']);

/**
 * @param e      a fight event (battle.js / duel.js)
 * @param line   its narration: { text, weak?, taunt? } (commentary.describe + taunts)
 * @param names  { a, b } fighter names
 * @param opts   { quiet } true while skipping ahead: only the final result sounds
 * @returns {Array<{type:'emit',event,payload}|{type:'sfx',name}|{type:'speak',text,opts}>}
 */
export function cueFor(e, line = {}, names, { quiet = false } = {}) {
  if (quiet && !FINAL.has(e.kind)) return [];
  const cues = [];
  const emit = (event, payload = {}) => cues.push({ type: 'emit', event, payload });
  const sfx = (name) => cues.push({ type: 'sfx', name });
  const say = (text, speaker, priority) => cues.push({ type: 'speak', text, opts: { speaker, priority } });
  const label = line.weak?.label;

  switch (e.kind) {
    case 'open':
      emit('battle:start', { repoA: names.a, repoB: names.b });
      break;
    case 'hit':
      emit('attack:normal', { attacker: names[e.actor], target: names[e.target], speak: false });
      sfx('damage');
      break;
    case 'crit':
      emit('attack:critical', { attacker: names[e.actor], target: names[e.target], ...(label ? { finding: label } : {}) });
      break;
    case 'special':
      emit('attack:ultimate', { attacker: names[e.actor], target: names[e.target] });
      break;
    case 'block':
      emit('defence:shield', { defender: names[e.target], speak: false });
      break;
    case 'dodge':
      sfx('normalAttack');
      break;
    case 'standoff':
      sfx('shield');
      break;
    case 'break':
      emit('defence:break', { defender: names[e.target], speak: false });
      say(`${names[e.target]}'s ${PART[line.weak?.part] || 'armour'} is shattered!${label ? ` ${label}!` : ''}`, 'announcer', 'high');
      break;
    case 'lowhp':
      emit('character:low-health', { target: names[e.actor] });
      break;
    case 'ko':
    case 'decision':
      emit('battle:victory', { winner: names[e.actor], loser: names[e.target] });
      break;
    case 'draw':
      emit('battle:draw');
      break;
    default:
      break;
  }
  // Trash talk, in the speaker's own voice, after the announcer.
  if (line.taunt && !quiet) say(line.taunt.text, SPEAKER[line.taunt.side], 'normal');
  return cues;
}

const KEY = 'commit-clash-sound';

export class Sound {
  /**
   * @param engine  the audio engine (or a stand-in with the same methods)
   * @param storage where the on/off choice is remembered (localStorage in the browser)
   */
  constructor(engine, storage = null) {
    this.engine = engine;
    this.storage = storage;
    this.ready = false;
    let saved = null;
    try { saved = storage?.getItem(KEY); } catch { /* private mode */ }
    this.enabled = saved !== 'off';
    // The fighters already trash-talk from real findings; skip the engine's stock jokes.
    engine.configure({ quips: false });
  }

  // Call from a click or key press: browsers only allow audio to start from one.
  async unlock() {
    if (!this.enabled) return false;
    this.ready = await this.engine.init();
    return this.ready;
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    try { this.storage?.setItem(KEY, this.enabled ? 'on' : 'off'); } catch { /* ignore */ }
    if (this.enabled) { this.engine.unmute?.(); void this.unlock(); } else { this.engine.stopAll(); this.engine.mute?.(); }
  }

  play(cues) {
    if (!this.enabled) return;
    for (const c of cues) {
      if (c.type === 'emit') this.engine.emit(c.event, c.payload);
      else if (c.type === 'sfx') this.engine.playSFX(c.name);
      else if (c.type === 'speak') this.engine.speak(c.text, c.opts);
    }
  }

  fightEvent(e, line, names, opts) { this.play(cueFor(e, line, names, opts)); }
  click() { if (this.enabled) this.engine.playSFX('click'); }
  scanStart(a, b) { if (this.enabled) this.engine.emit('scan:start', { repoA: a, repoB: b }); }
  scanDone() { if (this.enabled) this.engine.emit('scan:complete'); }
  paused() { this.engine.stopAll(); }
  resumed() { if (this.enabled) this.engine.startMusic(); }
  stop() { this.engine.stopAll(); }
}
