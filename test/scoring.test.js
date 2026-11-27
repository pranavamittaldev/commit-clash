import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WEIGHT_PRESETS, weightedTotal, scoreRepo, toFighter, thresholds } from '../server/scoring.js';

test('weightedTotal matches the hand-worked example table', () => {
  const w = WEIGHT_PRESETS.table.weights; // the hand-worked table used these weights
  const a = { codeQuality: 8, testing: 7, architecture: 7, security: 9, documentation: 6, maintainability: 8, dependencies: 7 };
  const b = { codeQuality: 6, testing: 4, architecture: 8, security: 6, documentation: 9, maintainability: 5, dependencies: 7 };
  assert.equal(weightedTotal(a, w), 7.55);
  assert.equal(weightedTotal(b, w), 6.15);
});

test('every preset sums to 100%', () => {
  for (const [name, p] of Object.entries(WEIGHT_PRESETS)) {
    const sum = Object.values(p.weights).reduce((s, v) => s + v, 0);
    assert.ok(Math.abs(sum - 1) < 1e-9, `${name} sums to ${sum}`);
  }
});

test('thresholds follow the fixed bands', () => {
  assert.equal(thresholds.complexity(3), 10);
  assert.equal(thresholds.complexity(7), 7);
  assert.equal(thresholds.complexity(12), 5);
  assert.equal(thresholds.complexity(20), 3);
  assert.equal(thresholds.duplication(1), 10);
  assert.equal(thresholds.duplication(5), 6);
  assert.equal(thresholds.duplication(15), 4);
  assert.equal(thresholds.duplication(25), 2);
  assert.equal(thresholds.recencyDays(10), 10);
  assert.equal(thresholds.recencyDays(400), 2);
});

const healthy = {
  sample: { files: 20, codeLines: 4000, commentLines: 600, functions: 200, decisions: 600, longLines: 20, duplicationPct: 2, secrets: [] },
  tree: { sourceFiles: 120, testFiles: 40, rootSourceFiles: 2, godFiles: 1, maxFilesInDir: 18, workflows: 3, hasDependabot: true, hasSecurityMd: true, hasLockfile: true, hasManifest: true, sensitiveFiles: [], hasLicenseFile: true, hasContributing: true, hasChangelog: true, hasDocsDir: true, truncated: false },
  readme: { words: 900, hasSetup: true, hasCodeBlock: true },
  activity: { daysSincePush: 3, commits90: 80, contributors: 25, hasReleases: true, openIssues: 40, closedIssues: 400 },
  deps: { count: 18, manifest: 'package.json', license: 'MIT' },
  community: { stars: 50000, forks: 5000 },
};

const neglected = {
  sample: { files: 6, codeLines: 3000, commentLines: 10, functions: 15, decisions: 400, longLines: 600, duplicationPct: 28, secrets: [{ kind: 'AWS access key', file: 'a.js', preview: 'AKIA…' }] },
  tree: { sourceFiles: 30, testFiles: 0, rootSourceFiles: 25, godFiles: 6, maxFilesInDir: 25, workflows: 0, hasDependabot: false, hasSecurityMd: false, hasLockfile: false, hasManifest: true, sensitiveFiles: ['.env'], hasLicenseFile: false, hasContributing: false, hasChangelog: false, hasDocsDir: false, truncated: false },
  readme: { words: 0, hasSetup: false, hasCodeBlock: false },
  activity: { daysSincePush: 900, commits90: 0, contributors: 1, hasReleases: false, openIssues: 30, closedIssues: 2 },
  deps: { count: 140, manifest: 'package.json', license: null },
  community: { stars: 2, forks: 0 },
};

test('scoreRepo rates a healthy repo high and a neglected one low on every parameter', () => {
  const good = scoreRepo(healthy);
  const bad = scoreRepo(neglected);
  for (const key of Object.keys(good.scores)) {
    assert.ok(good.scores[key] >= 1 && good.scores[key] <= 10, `${key} in range`);
    assert.ok(bad.scores[key] >= 1 && bad.scores[key] <= 10, `${key} in range`);
    assert.ok(good.scores[key] > bad.scores[key], `${key}: ${good.scores[key]} should beat ${bad.scores[key]}`);
  }
  assert.ok(good.scores.security >= 9);
  assert.ok(bad.scores.security <= 3);
});

test('scoreRepo explains each parameter with evidence', () => {
  const r = scoreRepo(neglected);
  for (const key of Object.keys(r.scores)) {
    assert.ok(Array.isArray(r.evidence[key]) && r.evidence[key].length > 0, `${key} has evidence`);
  }
  assert.ok(r.evidence.testing.some((e) => /no test files/i.test(e)));
  assert.ok(r.evidence.security.some((e) => /AWS access key/.test(e)));
});

test('toFighter maps scores to battle stats', () => {
  const f = toFighter(scoreRepo(healthy).scores);
  for (const k of ['hp', 'attack', 'defense', 'speed', 'guard', 'special', 'stamina']) assert.equal(typeof f[k], 'number');
  const weak = toFighter(scoreRepo(neglected).scores);
  assert.ok(f.hp > weak.hp && f.attack > weak.attack);
});
