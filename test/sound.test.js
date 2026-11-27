// Which sound, voice line and music cue each fight event gets (public/game/sound.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cueFor, Sound } from '../public/game/sound.js';

const names = { a: 'express', b: 'flask' };
const ev = (kind, extra = {}) => ({ kind, actor: 'a', target: 'b', turn: 3, damage: 12, hp: { a: 1, b: 1 }, meter: { a: 0, b: 0 }, ...extra });
const kinds = (cues) => cues.map((c) => (c.type === 'emit' ? c.event : c.type === 'sfx' ? `sfx:${c.name}` : `speak:${c.opts.speaker}`));

test('the bell rings with both names, and the music starts with it', () => {
  const cues = cueFor(ev('open'), { text: '' }, names);
  assert.deepEqual(cues[0], { type: 'emit', event: 'battle:start', payload: { repoA: 'express', repoB: 'flask' } });
});

test('a normal hit is a swoosh and a bonk, with no announcer chatter', () => {
  assert.deepEqual(kinds(cueFor(ev('hit'), { text: '' }, names)), ['attack:normal', 'sfx:damage']);
  assert.equal(cueFor(ev('hit'), { text: '' }, names)[0].payload.speak, false);
});

test('a critical hit announces the weak spot it exposed', () => {
  const [c] = cueFor(ev('crit'), { text: '', weak: { label: 'Security breached', param: 'security' } }, names);
  assert.equal(c.event, 'attack:critical');
  assert.equal(c.payload.finding, 'Security breached');
});

test('shattered armour gets the glass crash and a line naming the part and the problem', () => {
  const cues = cueFor(ev('break', { part: 'helmet', damage: 0 }), { text: '', weak: { label: 'No test cover', part: 'helmet' } }, names);
  assert.deepEqual(kinds(cues), ['defence:break', 'speak:announcer']);
  assert.equal(cues[1].text, "flask's helmet is shattered! No test cover!");
});

test('the fighters say their trash talk in their own voices', () => {
  const cues = cueFor(ev('hit'), { text: '', taunt: { side: 'b', text: 'Is that your best commit?' } }, names);
  const said = cues.find((c) => c.type === 'speak');
  assert.deepEqual(said, { type: 'speak', text: 'Is that your best commit?', opts: { speaker: 'warriorB', priority: 'normal' } });
});

test('knockouts and decisions crown the winner; a draw is a draw', () => {
  assert.deepEqual(cueFor(ev('ko'), { text: '' }, names)[0].payload, { winner: 'express', loser: 'flask' });
  assert.equal(cueFor(ev('decision', { actor: 'b', target: 'a' }), { text: '' }, names)[0].payload.winner, 'flask');
  assert.equal(cueFor(ev('draw'), { text: '' }, names)[0].event, 'battle:draw');
});

test('skipping to the result stays quiet until the final bell', () => {
  assert.deepEqual(cueFor(ev('hit'), { text: '', taunt: { side: 'a', text: 'x' } }, names, { quiet: true }), []);
  assert.equal(cueFor(ev('ko'), { text: '' }, names, { quiet: true })[0].event, 'battle:victory');
});

function fakeEngine() {
  const calls = [];
  const rec = (name) => (...args) => { calls.push([name, ...args]); };
  return {
    calls,
    init: async () => { calls.push(['init']); return true; },
    emit: rec('emit'), speak: rec('speak'), playSFX: rec('playSFX'), stopAll: rec('stopAll'), startMusic: rec('startMusic'),
    configure: rec('configure'), mute: rec('mute'), unmute: rec('unmute'),
  };
}
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test('Sound plays nothing when switched off, and remembers the choice', async () => {
  const engine = fakeEngine();
  const store = memory();
  const s = new Sound(engine, store);
  await s.unlock();
  s.setEnabled(false);
  engine.calls.length = 0;
  s.fightEvent(ev('crit'), { text: '' }, names);
  s.click();
  assert.deepEqual(engine.calls, []);
  assert.equal(new Sound(fakeEngine(), store).enabled, false, 'the next visit stays muted');
  s.setEnabled(true);
  s.fightEvent(ev('crit'), { text: '' }, names);
  assert.equal(engine.calls.at(-1)[1], 'attack:critical');
});

test('Sound turns off the engine\'s stock quips: the fighters already talk from real findings', () => {
  const engine = fakeEngine();
  new Sound(engine, memory());
  assert.ok(engine.calls.some(([name, opts]) => name === 'configure' && opts.quips === false));
});
