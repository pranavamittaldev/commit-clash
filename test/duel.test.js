import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDuel, playRound, canSpecial } from '../public/game/duel.js';
import { narrate } from '../public/game/commentary.js';

const even = { hp: 170, attack: 75, defense: 70, speed: 70, guard: 70, special: 70, stamina: 70 };
const kinds = (events) => events.map((e) => e.kind);

test('a new duel starts with an opening event and full health', () => {
  const d = createDuel(even, even, 1);
  assert.equal(d.events[0].kind, 'open');
  assert.equal(d.f.a.cur, 170);
  assert.equal(d.over, false);
});

test('strike into guard is always blocked and feeds the guard a meter boost', () => {
  for (let s = 0; s < 30; s++) {
    const d = createDuel(even, even, s);
    const ev = playRound(d, 'strike', 'guard');
    const blow = ev.find((e) => e.actor === 'a' && ['hit', 'crit', 'block', 'dodge'].includes(e.kind));
    assert.equal(blow.kind, 'block', `seed ${s}`);
    assert.ok(d.f.b.meter >= 15);
    assert.ok(!ev.some((e) => e.actor === 'b' && e.kind !== 'lowhp'), 'the guarding side does not attack');
  }
});

test('guard against guard is a standoff that builds both meters', () => {
  const d = createDuel(even, even, 2);
  const ev = playRound(d, 'guard', 'guard');
  assert.deepEqual(kinds(ev), ['standoff']);
  assert.ok(d.f.a.meter > 0 && d.f.b.meter > 0);
  assert.equal(d.f.a.cur, 170);
});

test('strike against strike: both swing, faster side first', () => {
  const fast = { ...even, speed: 95 };
  const d = createDuel(even, fast, 3);
  const ev = playRound(d, 'strike', 'strike').filter((e) => e.kind !== 'lowhp');
  assert.equal(ev.length, 2);
  assert.equal(ev[0].actor, 'b');
});

test('special needs a full meter; when full it lands through a guard for big damage', () => {
  const d = createDuel(even, even, 4);
  assert.equal(canSpecial(d, 'a'), false);
  d.f.a.meter = 100;
  assert.equal(canSpecial(d, 'a'), true);
  const ev = playRound(d, 'special', 'guard');
  const sp = ev.find((e) => e.kind === 'special');
  assert.ok(sp && sp.damage > 20);
  assert.equal(d.f.a.meter, 0);
});

test('special without a full meter falls back to a strike', () => {
  const d = createDuel(even, even, 5);
  const ev = playRound(d, 'special', 'guard');
  assert.ok(!ev.some((e) => e.kind === 'special'));
});

test('the duel ends in a KO or a decision and refuses more rounds', () => {
  const glass = { ...even, hp: 30, defense: 0, guard: 0, speed: 0 };
  const d = createDuel({ ...even, attack: 100 }, glass, 6);
  let rounds = 0;
  while (!d.over && rounds < 40) { playRound(d, 'strike', 'strike'); rounds++; }
  assert.equal(d.over, true);
  assert.equal(d.winner, 'a');
  assert.equal(d.method, 'ko');
  assert.equal(d.events.at(-1).kind, 'ko');
  assert.deepEqual(playRound(d, 'strike', 'strike'), []);

  const wall = createDuel(even, even, 7, { maxTurns: 3 });
  for (let i = 0; i < 3; i++) playRound(wall, 'guard', 'guard');
  assert.equal(wall.over, true);
  assert.equal(wall.method, 'decision');
});

test('standoff narrates', () => {
  const d = createDuel(even, even, 8);
  const [e] = playRound(d, 'guard', 'guard');
  const line = narrate(e, { names: { a: 'vue', b: 'svelte' } }, () => 0.5);
  assert.match(line, /vue/);
  assert.match(line, /svelte/);
});
