// The second round of parameters: TODO markers, mixed indentation, CI pass rate,
// kinds of tests, outdated dependencies, community, and the Go root-folder rule.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSource, declaredMajor, isMajorBehind, detectTestKinds, parseRequirement } from '../server/metrics.js';
import { scoreRepo, thresholds, PARAMS, WEIGHT_PRESETS, toFighter } from '../server/scoring.js';

test('analyzeSource counts TODO-style markers and spots mixed indentation', () => {
  const src = ['function a() {', '\t// TODO: tidy', '    return 1; // FIXME later', '}', '// HACK around a bug'].join('\n');
  const r = analyzeSource(src, 'js');
  assert.equal(r.todos, 3);
  assert.equal(r.mixedIndent, true);
  assert.equal(analyzeSource('def f():\n    return 1\n', 'py').mixedIndent, false);
  // gofmt indents with tabs and aligns with spaces, so Go is never "mixed"
  assert.equal(analyzeSource('func a() {\n\tx := 1\n  // aligned\n}\n', 'go').mixedIndent, false);
  // the " * " lines of a block comment are not real indentation
  assert.equal(analyzeSource('\tfoo();\n/**\n * doc\n */\n\tbar();\n', 'js').mixedIndent, false);
});

test('declaredMajor and isMajorBehind read npm and pip version specs', () => {
  assert.equal(declaredMajor('^4.17.1'), 4);
  assert.equal(declaredMajor('~1.2.0'), 1);
  assert.equal(declaredMajor('>=2.0 <3'), 2);
  assert.equal(declaredMajor('3.x'), 3);
  assert.equal(declaredMajor('*'), null);
  assert.equal(declaredMajor('latest'), null);
  assert.equal(declaredMajor('github:user/repo'), null);
  assert.equal(declaredMajor('workspace:*'), null);
  assert.equal(isMajorBehind('^4.17.1', '5.0.1'), true);
  assert.equal(isMajorBehind('^5.0.0', '5.9.0'), false);
  assert.equal(isMajorBehind('^0.3.0', '0.5.1'), true, '0.x minors count as majors');
  assert.equal(isMajorBehind('^0.5.0', '0.5.9'), false);
  assert.equal(isMajorBehind('*', '9.0.0'), false);
});

test('parseRequirement handles pinned and ranged pip lines', () => {
  assert.deepEqual(parseRequirement('flask==2.3.2'), { name: 'flask', spec: '2.3.2' });
  assert.deepEqual(parseRequirement('requests>=2.28,<3'), { name: 'requests', spec: '>=2.28,<3' });
  assert.deepEqual(parseRequirement('Django[argon2]~=4.2'), { name: 'Django', spec: '~=4.2' });
  assert.equal(parseRequirement('numpy'), null);
  assert.equal(parseRequirement('# comment'), null);
  assert.equal(parseRequirement('-e git+https://x'), null);
});

test('detectTestKinds sorts test paths into unit, integration and end-to-end', () => {
  assert.deepEqual(detectTestKinds(['test/app.test.js', 'test/integration/db.test.js', 'e2e/login.spec.ts']), { unit: true, integration: true, e2e: true });
  assert.deepEqual(detectTestKinds(['tests/test_api.py']), { unit: true, integration: false, e2e: false });
  assert.deepEqual(detectTestKinds([]), { unit: false, integration: false, e2e: false });
});

test('new thresholds follow fixed bands', () => {
  assert.equal(thresholds.todoPerKloc(0.5), 10);
  assert.equal(thresholds.todoPerKloc(12), 2);
  assert.equal(thresholds.outdatedShare(0), 10);
  assert.equal(thresholds.outdatedShare(0.6), 2);
  assert.equal(thresholds.community(0, 0), 1);
  assert.ok(thresholds.community(70000, 25000) >= 9.5);
  assert.ok(thresholds.community(100, 10) > thresholds.community(5, 0));
});

test('community is a parameter that counts only when a preset weights it, and never in the fight', () => {
  const p = PARAMS.find((x) => x.key === 'community');
  assert.ok(p, 'community is listed');
  assert.equal(p.stat, null);
  assert.equal(WEIGHT_PRESETS.balanced.weights.community, 0);
  assert.ok(WEIGHT_PRESETS.library.weights.community > 0);
  const f = toFighter({ codeQuality: 5, testing: 5, architecture: 5, security: 5, documentation: 5, maintainability: 5, dependencies: 5, community: 10 });
  assert.deepEqual(Object.keys(f).filter((k) => k !== 'power').sort(), ['attack', 'defense', 'guard', 'hp', 'special', 'speed', 'stamina']);
});

const base = {
  sample: { files: 10, codeLines: 2000, commentLines: 200, functions: 100, decisions: 250, longLines: 10, duplicationPct: 3, secrets: [], todos: 2, mixedIndentFiles: 0 },
  tree: { sourceFiles: 60, testFiles: 20, rootSourceFiles: 30, godFiles: 0, maxFilesInDir: 30, workflows: 2, hasDependabot: true, hasSecurityMd: false, hasLockfile: true, hasManifest: true, sensitiveFiles: [], hasLicenseFile: true, hasContributing: true, hasChangelog: false, hasDocsDir: false, truncated: false, primaryExt: 'js', testKinds: { unit: true, integration: false, e2e: false } },
  readme: { words: 500, hasSetup: true, hasCodeBlock: true },
  activity: { daysSincePush: 10, commits90: 30, contributors: 8, hasReleases: true, openIssues: 10, closedIssues: 50, ci: { runs: 20, passed: 19 } },
  deps: { count: 20, manifest: 'package.json', license: 'MIT', outdated: { checked: 20, behind: 1, names: ['left-pad'] } },
  community: { stars: 1200, forks: 90 },
};

test('failing CI costs testing points, and a mix of test kinds earns them', () => {
  const green = scoreRepo(base).scores.testing;
  const red = scoreRepo({ ...base, activity: { ...base.activity, ci: { runs: 20, passed: 6 } } }).scores.testing;
  assert.ok(red < green, `${red} < ${green}`);
  const kinds = scoreRepo({ ...base, tree: { ...base.tree, testKinds: { unit: true, integration: true, e2e: true } } }).scores.testing;
  assert.ok(kinds >= green);
  const ev = scoreRepo({ ...base, activity: { ...base.activity, ci: { runs: 20, passed: 6 } } }).evidence.testing.join(' ');
  assert.match(ev, /6 of the last 20 CI runs passed/);
});

test('outdated dependencies cost dependency points', () => {
  const fresh = scoreRepo(base).scores.dependencies;
  const stale = scoreRepo({ ...base, deps: { ...base.deps, outdated: { checked: 20, behind: 12, names: ['a', 'b'] } } });
  assert.ok(stale.scores.dependencies < fresh);
  assert.match(stale.evidence.dependencies.join(' '), /12 of 20 checked dependencies are a major version or more behind/);
});

test('TODO-heavy code and mixed indentation cost code quality points', () => {
  const clean = scoreRepo(base).scores.codeQuality;
  const messy = scoreRepo({ ...base, sample: { ...base.sample, todos: 60, mixedIndentFiles: 5 } }).scores.codeQuality;
  assert.ok(messy < clean);
});

test('Go projects are not penalised for files in the root folder', () => {
  const js = scoreRepo(base).scores.architecture;
  const go = scoreRepo({ ...base, tree: { ...base.tree, primaryExt: 'go' } });
  assert.ok(go.scores.architecture > js);
  assert.match(go.evidence.architecture.join(' '), /Go/);
});

test('analyses cached before these parameters still score', () => {
  const old = { ...base, community: undefined, sample: { ...base.sample, todos: undefined, mixedIndentFiles: undefined },
    activity: { ...base.activity, ci: undefined }, deps: { ...base.deps, outdated: undefined }, tree: { ...base.tree, testKinds: undefined, primaryExt: undefined } };
  const r = scoreRepo(old);
  for (const v of Object.values(r.scores)) assert.ok(v >= 1 && v <= 10);
});
