// Specific, located weak spots (file and line) and the trash talk built from them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSource, duplicateBlocks, duplicationPercent, untestedFiles } from '../server/metrics.js';
import { buildFindings, HIT_LABELS } from '../server/findings.js';
import { describe as describeEvent, narrate, makeWeakSpotPicker } from '../public/game/commentary.js';
import { taunt } from '../public/game/taunts.js';
import { mulberry32 } from '../public/game/battle.js';

test('analyzeSource lists TODO markers with their line and the longest line', () => {
  const long = 'x'.repeat(150);
  const r = analyzeSource(['const a = 1;', '// TODO: handle the empty cart', `const b = "${long}";`, '// FIXME broken on Safari'].join('\n'), 'js');
  assert.deepEqual(r.todoList[0], { line: 2, text: 'handle the empty cart' });
  assert.deepEqual(r.todoList[1], { line: 4, text: 'broken on Safari' });
  assert.equal(r.longest.line, 3);
  assert.ok(r.longest.length > 150);
});

test('duplicateBlocks reports where a copy-pasted block lives in both files, as one block', () => {
  const block = ['let total = 0;', 'for (const item of items) {', '  total += item.price * item.qty;', '  log(item.name);', '  audit(item);', 'return total;'];
  const a = ['// a', 'function a(items) {', ...block, '}'].join('\n');
  const b = ['function b(items) {', '', ...block, '}'].join('\n');
  const r = duplicateBlocks([{ path: 'src/a.js', text: a }, { path: 'src/b.js', text: b }]);
  assert.equal(r.blocks.length, 1, 'overlapping windows merge into one block');
  assert.deepEqual(r.blocks[0].a, { path: 'src/a.js', line: 3 });
  assert.deepEqual(r.blocks[0].b, { path: 'src/b.js', line: 3 });
  assert.equal(r.blocks[0].lines, 6);
  assert.equal(r.percent, duplicationPercent([a, b]));
});

test('identical licence headers and comments are not copy-pasted code', () => {
  const header = ['/*!', ' * express', ' * Copyright(c) 2009-2013 TJ Holowaychuk', ' * MIT Licensed', ' */', '', "'use strict';"];
  const a = [...header, 'module.exports = a;', 'function a() { return 1; }'].join('\n');
  const b = [...header, 'module.exports = b;', 'function b() { return 2; }'].join('\n');
  assert.equal(duplicateBlocks([{ path: 'a.js', text: a }, { path: 'b.js', text: b }]).blocks.length, 0);
});

test('a lone test.js or tests.py counts as a test file', async () => {
  const { classifyPath, analyzeReadme } = await import('../server/metrics.js');
  assert.equal(classifyPath('test.js'), 'test');
  assert.equal(classifyPath('pkg/tests.py'), 'test');
  assert.equal(classifyPath('src/contest.js'), 'source');
  assert.equal(analyzeReadme('# Thing\n\n```\npip install thing\n```\n').hasSetup, true);
  assert.equal(analyzeReadme('# Thing\n\nIt does things.\n').hasSetup, false);
});

test('the secret scan also covers small text files with no code extension, suspicious names first', async () => {
  const { secretScanTargets } = await import('../server/metrics.js');
  const blobs = [
    { path: 'keys', size: 2740, type: 'blob' },
    { path: 'new_key', size: 149, type: 'blob' },
    { path: 'logo.png', size: 4000, type: 'blob' },
    { path: 'node_modules/x/creds.txt', size: 100, type: 'blob' },
    { path: 'data/huge.csv', size: 900000, type: 'blob' },
    { path: 'notes.txt', size: 300, type: 'blob' },
    { path: 'src/app.js', size: 3000, type: 'blob' },
  ];
  const t = secretScanTargets(blobs, new Set(['src/app.js'])).map((b) => b.path);
  assert.deepEqual(t.slice(0, 2).sort(), ['keys', 'new_key']);
  assert.ok(t.includes('notes.txt'));
  for (const skip of ['logo.png', 'node_modules/x/creds.txt', 'data/huge.csv', 'src/app.js']) assert.ok(!t.includes(skip), skip);
  // Documentation, examples and test fixtures show sample keys on purpose.
  const docs = secretScanTargets([
    { path: 'docs/config.rst', size: 900, type: 'blob' }, { path: 'README.md', size: 900, type: 'blob' },
    { path: 'examples/app/settings.py', size: 300, type: 'blob' }, { path: 'tests/fixtures/key.pem', size: 300, type: 'blob' },
    { path: 'deploy/secrets.yml', size: 300, type: 'blob' },
  ], new Set()).map((b) => b.path);
  assert.deepEqual(docs, ['deploy/secrets.yml']);
});

test('untestedFiles finds big source files with no matching test file', () => {
  const sources = [
    { path: 'src/router.js', size: 9000 }, { path: 'src/view.js', size: 4000 },
    { path: 'src/index.js', size: 8000 }, { path: 'lib/app.py', size: 12000 }, { path: 'cmd/server.go', size: 100 },
  ];
  const tests = ['test/view.test.js', 'tests/test_app.py', 'cmd/server_test.go'];
  assert.deepEqual(untestedFiles(sources, tests), ['src/router.js']);
  // A test whose name contains the file's name counts (Flask's test_appctx.py covers ctx.py).
  const flask = [{ path: 'src/flask/ctx.py', size: 15000 }, { path: 'src/flask/app.py', size: 60000 }, { path: 'src/flask/views.py', size: 6000 }];
  assert.deepEqual(untestedFiles(flask, ['tests/test_appctx.py', 'tests/test_basic.py', 'tests/test_views.py', 'tests/test_app.py']), []);
  // Example, demo and benchmark code is never accused of lacking tests.
  assert.deepEqual(untestedFiles([...sources, { path: 'examples/mvc/lib/boot.js', size: 50000 }], tests), ['src/router.js']);
  // Tests named after features (Express style) match almost no file, so say nothing.
  const express = [{ path: 'lib/response.js', size: 30000 }, { path: 'lib/request.js', size: 12000 }, { path: 'lib/view.js', size: 4000 }];
  assert.deepEqual(untestedFiles(express, ['test/res.send.js', 'test/app.use.js', 'test/req.query.js']), []);
});

const input = {
  perFile: [
    { path: 'src/app.js', codeLines: 400, commentLines: 0, functions: 10, decisions: 120, todoList: [{ line: 88, text: 'remove this hack' }], longest: { line: 12, length: 210 }, mixedIndent: true },
    { path: 'src/util.js', codeLines: 50, commentLines: 10, functions: 5, decisions: 5, todoList: [], longest: null, mixedIndent: false },
  ],
  dupBlocks: [{ a: { path: 'src/app.js', line: 40 }, b: { path: 'src/util.js', line: 3 }, lines: 9 }],
  secrets: [{ kind: 'AWS access key', file: 'src/config.js', line: 12, preview: 'AKIA… (20 chars)' }],
  sensitiveFiles: ['.env'],
  untested: ['src/app.js'],
  giantFiles: [{ path: 'src/huge.js', kb: 120 }],
  busiestDir: { dir: 'src', count: 85 },
  rootLoose: 0,
  isGo: false,
  tree: { testFiles: 2, workflows: 1, hasLockfile: false, hasManifest: true, hasDependabot: false, hasLicenseFile: false },
  readme: { words: 40, hasSetup: false },
  activity: { daysSincePush: 400, commits90: 0, contributors: 1, openIssues: 30, ci: { runs: 10, passed: 4 }, ciFail: { name: 'Node CI', date: '2026-11-02' } },
  outdated: { details: [{ name: 'cookie', spec: '^0.7.1', latest: '2.0.2' }] },
};

test('buildFindings turns raw facts into located weak spots for every parameter', () => {
  const f = buildFindings(input);
  const all = (k) => f[k].map((x) => x.text).join(' | ');
  assert.match(all('security'), /Possible AWS access key in src\/config\.js at line 12/);
  assert.match(all('security'), /\.env is committed/);
  assert.match(all('codeQuality'), /TODO left in src\/app\.js at line 88/);
  assert.match(all('codeQuality'), /9 lines in src\/app\.js at line 40 are copy-pasted in src\/util\.js at line 3/);
  assert.match(all('codeQuality'), /src\/app\.js averages 13 branches per function/);
  assert.match(all('testing'), /src\/app\.js has no test file/);
  assert.match(all('testing'), /6 of the last 10 CI runs failed/);
  assert.match(all('architecture'), /src\/huge\.js is 120 KB in one file/);
  assert.match(all('architecture'), /src holds 85 source files/);
  assert.match(all('documentation'), /src\/app\.js has 400 lines and not one comment/);
  assert.match(all('maintainability'), /Last push was 400 days ago/);
  assert.match(all('dependencies'), /cookie is pinned at \^0\.7\.1; the latest is 2\.0\.2/);
  const sec = f.security.find((x) => /AWS/.test(x.text));
  assert.equal(sec.file, 'src/config.js');
  assert.equal(sec.line, 12);
  for (const k of Object.keys(HIT_LABELS)) assert.equal(typeof HIT_LABELS[k], 'string');
});

const ctx = (findings) => ({
  names: { a: 'express', b: 'flask' },
  scores: {
    a: { codeQuality: 9, testing: 9, architecture: 9, security: 9, documentation: 9, maintainability: 9, dependencies: 9, community: 9 },
    b: { codeQuality: 6, testing: 8, architecture: 9, security: 3, documentation: 9, maintainability: 9, dependencies: 7, community: 9 },
  },
  evidence: { a: {}, b: {} },
  findings: { a: {}, b: findings },
});

test('a landed hit says why: the defender\'s weakest parameter first, with file and line', () => {
  const c = ctx(buildFindings(input));
  c.pick = makeWeakSpotPicker(c);
  const hit = (n) => ({ kind: 'hit', actor: 'a', target: 'b', damage: 14, turn: n, hp: { a: 1, b: 1 }, meter: { a: 0, b: 0 } });
  const first = describeEvent(hit(1), c, mulberry32(1));
  assert.match(first.text, /express .*14.* Security breached: Possible AWS access key in src\/config\.js at line 12\./);
  assert.equal(first.weak.param, 'security');
  const second = describeEvent(hit(2), c, mulberry32(1));
  assert.equal(second.weak.param, 'codeQuality', 'then the next weakest parameter');
  const third = describeEvent(hit(3), c, mulberry32(1));
  assert.equal(third.weak.param, 'dependencies');
});

test('without findings a hit still narrates plainly', () => {
  const c = ctx({});
  c.pick = makeWeakSpotPicker(c);
  const line = narrate({ kind: 'hit', actor: 'a', target: 'b', damage: 9, turn: 1, hp: { a: 1, b: 1 }, meter: { a: 0, b: 0 } }, c, mulberry32(2));
  assert.match(line, /express/);
  assert.doesNotMatch(line, /breached/);
});

test('taunts: always on the bell and the KO, built from real findings, short and dash-free', () => {
  const c = ctx(buildFindings(input));
  const open = taunt({ kind: 'open', actor: 'a', target: 'b', turn: 0 }, c, mulberry32(3));
  assert.equal(open.side, 'a');
  assert.ok(open.text.length > 5 && open.text.length <= 110, open.text);
  const ko = taunt({ kind: 'ko', actor: 'a', target: 'b', turn: 9 }, c, mulberry32(3));
  assert.equal(ko.side, 'a');
  const lines = new Set();
  for (let s = 0; s < 300; s++) {
    for (const kind of ['open', 'hit', 'crit', 'block', 'dodge', 'special', 'lowhp', 'tired', 'standoff', 'ko', 'decision']) {
      const t = taunt({ kind, actor: 'a', target: 'b', turn: 3, damage: 10 }, c, mulberry32(s));
      if (!t) continue;
      assert.ok(!/—|–|undefined|null|NaN/.test(t.text), t.text);
      assert.ok(t.text.length <= 110, t.text);
      lines.add(t.text);
    }
  }
  assert.ok(lines.size >= 20, `plenty of variety (${lines.size})`);

  // Within one fight a line is not repeated while others are unused.
  const fight = { ...ctx(buildFindings(input)), said: new Set() };
  const said = [];
  for (let s = 0; s < 3; s++) {
    const t = taunt({ kind: 'special', actor: 'a', target: 'b', turn: 3, damage: 30 }, fight, () => 0.01);
    said.push(t.text);
  }
  assert.equal(new Set(said).size, 3, said.join(' / '));
  assert.ok([...lines].some((l) => /config\.js|line 88|huge\.js|cookie/.test(l)), 'some taunts name a real file or package');
});
