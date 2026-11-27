// From the famous-vs-individual benchmark: big projects were judged on their
// tutorials and fixtures, and fights ignored the overall score.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyPath } from '../server/metrics.js';
import { scoreRepo, toFighter, weightedTotal, WEIGHT_PRESETS } from '../server/scoring.js';
import { simulate } from '../public/game/battle.js';

test('tutorials, docs code, fixtures, demos and benchmarks are example code, not the product', () => {
  for (const p of ['docs_src/security/tutorial004.py', 'docs/conf.py', 'fixtures/legacy-jsx-runtimes/react-14/cjs/x.js',
    'examples/mvc/index.js', 'tutorials/one.py', 'demo/app.js', 'benchmarks/run.js', 'sandbox/try.ts', 'playground/a.vue']) {
    assert.equal(classifyPath(p), 'example', p);
  }
  assert.equal(classifyPath('src/app.js'), 'source');
  assert.equal(classifyPath('packages/core/src/index.ts'), 'source');
});

const base = {
  sample: { files: 40, codeLines: 8000, commentLines: 800, functions: 400, decisions: 900, longLines: 20, duplicationPct: 2, secrets: [], todos: 2, mixedIndentFiles: 0, structuredLines: 8000 },
  tree: { sourceFiles: 80, testFiles: 40, rootSourceFiles: 1, godFiles: 0, maxFilesInDir: 15, workflows: 2, hasDependabot: true, hasSecurityMd: false, hasLockfile: true, hasManifest: true, sensitiveFiles: [], hasLicenseFile: true, hasContributing: true, hasChangelog: true, hasDocsDir: true, primaryExt: 'ts' },
  readme: { words: 900, hasSetup: true, hasCodeBlock: true },
  activity: { daysSincePush: 2, commits90: 100, contributors: 100, hasReleases: true, openIssues: 50, closedIssues: 900 },
  deps: { count: 20, manifest: 'package.json', license: 'MIT' },
  community: { stars: 50000, forks: 5000 },
};
const generic = (n) => Array.from({ length: n }, (_, i) => ({ kind: 'Hard-coded credential', file: `a${i}.js`, line: 1, preview: 'x' }));

test('a handful of generic credential matches cost less than one real cloud key', () => {
  const noisy = scoreRepo({ ...base, sample: { ...base.sample, secrets: generic(10) } }).scores.security;
  const aws = scoreRepo({ ...base, sample: { ...base.sample, secrets: [{ kind: 'AWS access key', file: 'k.js', line: 2, preview: 'AKIA…' }] } }).scores.security;
  assert.ok(noisy >= 5, `ten generic matches: ${noisy}`);
  assert.ok(aws <= 6, `one AWS key: ${aws}`);
});

test('every fighter carries a power level: its balanced total', () => {
  const r = scoreRepo(base);
  const f = toFighter(r.scores);
  assert.equal(f.power, weightedTotal(r.scores, WEIGHT_PRESETS.balanced.weights));
});

test('the fight follows the overall score: same stats, higher power wins most fights', () => {
  const stats = { hp: 170, attack: 80, defense: 80, speed: 80, guard: 80, special: 80, stamina: 80 };
  let wins = 0;
  for (let s = 0; s < 300; s++) if (simulate({ ...stats, power: 9 }, { ...stats, power: 7.5 }, { seed: s }).winner === 'a') wins++;
  assert.ok(wins >= 240, `power 9 vs 7.5 won ${wins}/300`);
});
