// Breakable armour: severe real weaknesses become armour pieces that crack
// under hits and shatter, and a post-match autopsy says what caused the loss.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildArmor } from '../server/armor.js';
import { simulate, mulberry32 } from '../public/game/battle.js';
import { createDuel, playRound } from '../public/game/duel.js';
import { describe as describeEvent, makeWeakSpotPicker } from '../public/game/commentary.js';
import { buildAutopsy, FIX_ADVICE } from '../public/game/autopsy.js';

const godFinding = { tag: 'giant', text: 'src/app.js is 2,400 lines long in one file', file: 'src/app.js', lines: 2400 };

test('a repo whose code is mostly one 2,400-line god file gets a weak shield', () => {
  const parts = buildArmor({
    perFile: [{ path: 'src/app.js', totalLines: 2400 }, { path: 'src/util.js', totalLines: 300 }],
    findings: { architecture: [godFinding] },
    tree: { testFiles: 10 }, activity: {}, deps: {}, secrets: [],
  });
  const shield = parts.find((p) => p.kind === 'shield');
  assert.ok(shield, JSON.stringify(parts));
  assert.equal(shield.param, 'architecture');
  assert.ok(shield.durability <= 3, `${shield.durability}`);
  assert.match(shield.finding.text, /2,400 lines/);
});

test('a big healthy repo with a few long files out of thousands gets no shield', () => {
  const perFile = Array.from({ length: 2000 }, (_, i) => ({ path: `src/f${i}.js`, totalLines: i < 3 ? 1200 : 200 }));
  const parts = buildArmor({ perFile, findings: { architecture: [] }, tree: { testFiles: 900 }, activity: { ci: { runs: 20, passed: 20 } }, deps: {}, secrets: [] });
  assert.deepEqual(parts, []);
});

test('helmet for no tests or failing CI, gauntlets for stale packages, mask for a real key; three pieces at most, worst first', () => {
  const parts = buildArmor({
    perFile: [{ path: 'a.js', totalLines: 2500 }],
    findings: {
      architecture: [godFinding], testing: [{ tag: 'notests', text: 'There is not a single test file in the repo' }],
      dependencies: [{ tag: 'outdated', text: 'cookie is pinned at ^0.7.1; the latest is 2.0.2', name: 'cookie' }],
      security: [{ tag: 'secret', text: 'Possible AWS access key in src/config.js at line 12', kind: 'AWS access key', file: 'src/config.js', line: 12 }],
    },
    tree: { testFiles: 0 }, activity: {}, deps: { outdated: { checked: 10, behind: 6 } },
    secrets: [{ kind: 'AWS access key', file: 'src/config.js', line: 12 }],
  });
  assert.equal(parts.length, 3);
  assert.deepEqual(parts.map((p) => p.kind).sort(), ['helmet', 'mask', 'shield']);
  for (const p of parts) assert.ok(p.durability >= 2 && p.durability <= 6);
});

const fighter = { hp: 170, attack: 80, defense: 80, speed: 70, guard: 60, special: 60, stamina: 80, power: 8 };
const shield = (durability) => ({ id: 'shield', kind: 'shield', param: 'architecture', durability, finding: godFinding });

test('hits crack armour, and at zero it shatters once, cutting defense', () => {
  let broke = 0;
  for (let s = 0; s < 40; s++) {
    const sim = simulate(fighter, { ...fighter, parts: [shield(2)] }, { seed: s });
    const breaks = sim.events.filter((e) => e.kind === 'break');
    assert.ok(breaks.length <= 1);
    if (breaks.length) {
      broke++;
      const e = breaks[0];
      assert.equal(e.target, 'b');
      assert.equal(e.part, 'shield');
      const cracks = sim.events.filter((x) => x.part === 'shield' && x.kind !== 'break' && sim.events.indexOf(x) < sim.events.indexOf(e));
      assert.equal(cracks.length, 2, 'durability 2 means two cracking hits before it shatters');
    }
    assert.deepEqual(sim.parts.b.map((p) => p.id), ['shield']);
  }
  assert.ok(broke >= 30, `shattered in ${broke}/40 fights`);
});

test('weak armour costs fights: the same fighter loses more often wearing a brittle shield', () => {
  let plain = 0, armoured = 0;
  for (let s = 0; s < 300; s++) {
    if (simulate(fighter, fighter, { seed: s }).winner === 'b') plain++;
    if (simulate(fighter, { ...fighter, parts: [shield(2)] }, { seed: s }).winner === 'b') armoured++;
  }
  assert.ok(armoured < plain - 15, `without armour b won ${plain}, with a brittle shield ${armoured}`);
});

test('two-player mode cracks and shatters armour too', () => {
  const d = createDuel(fighter, { ...fighter, parts: [shield(2)] }, 5);
  let rounds = 0;
  while (!d.over && rounds < 30 && !d.events.some((e) => e.kind === 'break')) { playRound(d, 'strike', 'strike'); rounds++; }
  assert.ok(d.events.some((e) => e.kind === 'break' && e.part === 'shield'));
});

test('commentary names the part and the real file when armour cracks or shatters', () => {
  const sim = simulate(fighter, { ...fighter, parts: [shield(2)] }, { seed: 3 });
  const ctx = { names: { a: 'express', b: 'flask' }, scores: { a: {}, b: {} }, evidence: { a: {}, b: {} }, findings: { a: {}, b: {} }, parts: sim.parts };
  ctx.pick = makeWeakSpotPicker(ctx);
  const rng = mulberry32(1);
  const lines = sim.events.map((e) => ({ e, d: describeEvent(e, ctx, rng) }));
  const crack = lines.find(({ e }) => e.part && e.kind !== 'break');
  assert.match(crack.d.text, /shield/i);
  assert.match(crack.d.text, /src\/app\.js is 2,400 lines/);
  const shatter = lines.find(({ e }) => e.kind === 'break');
  if (shatter) assert.match(shatter.d.text, /flask's shield shatters/i);
});

test('the autopsy totals the damage each weak spot let through, lists broken armour and the fixes', () => {
  const sim = simulate({ ...fighter, power: 9 }, { ...fighter, power: 6, parts: [shield(2)] }, { seed: 2 });
  const ctx = {
    names: { a: 'express', b: 'flask' }, scores: { a: {}, b: { architecture: 4, dependencies: 5 } }, evidence: { a: {}, b: {} },
    findings: { a: {}, b: { architecture: [godFinding], dependencies: [{ tag: 'outdated', text: 'cookie is pinned at ^0.7.1; the latest is 2.0.2', name: 'cookie', latest: '2.0.2' }] } },
    parts: sim.parts,
  };
  ctx.pick = makeWeakSpotPicker(ctx);
  const rng = mulberry32(1);
  const lines = sim.events.map((e) => describeEvent(e, ctx, rng));
  const a = buildAutopsy(sim, lines, ctx);
  assert.equal(a.loser, 'b');
  assert.ok(a.damage.length > 0);
  const total = sim.events.filter((e) => e.target === 'b' && e.damage).reduce((s, e) => s + e.damage, 0);
  assert.equal(a.damage.reduce((s, d) => s + d.hp, 0), total, 'every point of damage is accounted for');
  assert.ok(a.damage.every((d, i, arr) => i === 0 || arr[i - 1].hp >= d.hp), 'biggest first');
  if (sim.events.some((e) => e.kind === 'break')) assert.match(a.broken[0].text, /2,400 lines/);
  assert.ok(a.fixes.length > 0 && a.fixes.every((f) => f.advice && f.text), JSON.stringify(a.fixes));
  const landed = new Set(sim.events.map((e, i) => (e.target === 'b' && e.damage ? lines[i].weak?.text : null)).filter(Boolean));
  assert.deepEqual(new Set(a.fixes.map((f) => f.text)), landed, 'one fix for each weak spot that let damage through');
  assert.equal(FIX_ADVICE.outdated({ name: 'cookie', latest: '2.0.2' }), 'Upgrade cookie to 2.0.2');
  for (const tag of ['dup', 'giant', 'todo', 'secret', 'notests', 'cifail', 'outdated', 'nolock', 'bus']) assert.equal(typeof FIX_ADVICE[tag], 'function', tag);
});
