import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulate, seedFrom, mulberry32 } from '../public/game/battle.js';
import { narrate } from '../public/game/commentary.js';

const strong = { hp: 196, attack: 90, defense: 100, speed: 95, guard: 90, special: 90, stamina: 90 };
const weak = { hp: 128, attack: 40, defense: 10, speed: 50, guard: 20, special: 15, stamina: 37 };
const even = { hp: 170, attack: 75, defense: 70, speed: 70, guard: 70, special: 70, stamina: 70 };

test('seeded RNG is deterministic', () => {
  const r1 = mulberry32(42), r2 = mulberry32(42);
  for (let i = 0; i < 5; i++) assert.equal(r1(), r2());
  assert.equal(seedFrom('a|b'), seedFrom('a|b'));
  assert.notEqual(seedFrom('a|b'), seedFrom('b|a'));
});

test('same seed, same fight', () => {
  const x = simulate(strong, even, { seed: 7 });
  const y = simulate(strong, even, { seed: 7 });
  assert.deepEqual(x, y);
});

test('a fight ends with a winner, HP never goes below zero, and events carry HP', () => {
  const r = simulate(strong, weak, { seed: 1 });
  assert.ok(['a', 'b', 'draw'].includes(r.winner));
  assert.ok(['ko', 'decision'].includes(r.method));
  assert.equal(r.events[0].kind, 'open');
  assert.ok(['ko', 'decision', 'draw'].includes(r.events.at(-1).kind));
  for (const e of r.events) {
    assert.ok(e.hp.a >= 0 && e.hp.b >= 0, 'hp never negative');
    assert.ok(e.meter.a >= 0 && e.meter.a <= 100 && e.meter.b >= 0 && e.meter.b <= 100);
  }
  if (r.method === 'ko') assert.equal(r.events.at(-1).hp[r.winner === 'a' ? 'b' : 'a'], 0);
});

test('a much stronger repo nearly always wins, from either corner', () => {
  let winsA = 0, winsB = 0;
  for (let s = 0; s < 200; s++) {
    if (simulate(strong, weak, { seed: s }).winner === 'a') winsA++;
    if (simulate(weak, strong, { seed: s }).winner === 'b') winsB++;
  }
  assert.ok(winsA >= 190, `strong won ${winsA}/200 from the left`);
  assert.ok(winsB >= 190, `strong won ${winsB}/200 from the right`);
});

test('an even match is close to a coin flip', () => {
  let wins = 0;
  for (let s = 0; s < 400; s++) if (simulate(even, { ...even }, { seed: s }).winner === 'a') wins++;
  assert.ok(wins > 140 && wins < 260, `left corner won ${wins}/400`);
});

test('fights last a watchable number of exchanges', () => {
  const lengths = [];
  for (let s = 0; s < 50; s++) lengths.push(simulate(even, even, { seed: s }).turns);
  const avg = lengths.reduce((a, b) => a + b, 0) / lengths.length;
  assert.ok(avg >= 6 && avg <= 20, `average ${avg} rounds`);
});

test('the round limit ends in a decision', () => {
  const wall = { hp: 200, attack: 10, defense: 100, speed: 50, guard: 100, special: 10, stamina: 100 };
  const r = simulate(wall, wall, { seed: 3, maxTurns: 5 });
  assert.equal(r.method, 'decision');
  assert.ok(r.turns <= 5);
});

test('every event kind narrates to a sentence that names a fighter and quotes evidence where it should', () => {
  const ctx = {
    names: { a: 'express', b: 'flask' },
    scores: { a: { codeQuality: 8.7, testing: 10, architecture: 10, security: 8, documentation: 9, maintainability: 9.6, dependencies: 7 },
              b: { codeQuality: 8, testing: 10, architecture: 9.3, security: 8, documentation: 8, maintainability: 9.2, dependencies: 10 } },
    evidence: {
      a: { codeQuality: ['Low complexity'], testing: ['92 test files'], architecture: ['Tidy folders'], security: ['No secrets found'], documentation: ['README: 1103 words'], maintainability: ['Last push 7 days ago'], dependencies: ['44 dependencies'] },
      b: { codeQuality: ['Short functions'], testing: ['48 test files'], architecture: ['No giant files'], security: ['Has a lockfile'], documentation: ['Has a docs folder'], maintainability: ['100+ contributors'], dependencies: ['12 dependencies'] },
    },
  };
  const r = simulate(strong, weak, { seed: 11 });
  const rng = mulberry32(5);
  for (const e of r.events) {
    const line = narrate(e, ctx, rng);
    assert.equal(typeof line, 'string');
    assert.ok(line.length > 5);
    assert.ok(/express|flask/.test(line), `names a fighter: ${line}`);
    assert.ok(!/—|–/.test(line), 'no dashes in copy');
  }
  const block = { kind: 'block', actor: 'a', target: 'b', damage: 4, turn: 2, hp: { a: 1, b: 1 }, meter: { a: 0, b: 0 } };
  assert.match(narrate(block, ctx, rng), /Has a lockfile/);
  // A good move never quotes a weakness, and a bad moment never quotes a strength.
  const mixed = { ...ctx, evidence: { ...ctx.evidence,
    b: { ...ctx.evidence.b, security: ['No Dependabot or Renovate config', 'No secrets found in 20 scanned files', 'Dependencies are not locked (no lockfile)'] },
    a: { ...ctx.evidence.a, dependencies: ['44 dependencies in package.json', 'No lockfile', 'License: MIT'] } } };
  for (let i = 0; i < 20; i++) {
    const r2 = mulberry32(i);
    assert.match(narrate(block, mixed, r2), /No secrets found/);
    const tired = { kind: 'tired', actor: 'a', target: 'b', turn: 9, hp: { a: 1, b: 1 }, meter: { a: 0, b: 0 } };
    assert.doesNotMatch(narrate(tired, mixed, r2), /License: MIT/);
  }
  const special = { kind: 'special', actor: 'a', target: 'b', damage: 40, turn: 5, hp: { a: 1, b: 1 }, meter: { a: 0, b: 0 } };
  assert.match(narrate(special, ctx, rng), /README: 1103 words/);
});
