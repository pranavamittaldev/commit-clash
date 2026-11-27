// Regression tests from "Apollo-11 lost to a one-file repo": languages the
// analyzer did not know were invisible, and tiny samples got extreme scores.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyPath, analyzeSource } from '../server/metrics.js';
import { scoreRepo } from '../server/scoring.js';

test('assembly, HTML, CSS and shell count as source code', () => {
  for (const p of ['Comanche055/AGC_BLOCK_TWO_SELF_CHECK.agc', 'boot/start.s', 'kernel/entry.asm', 'index.html', 'pages/fees.htm', 'css/style.css', 'scss/app.scss', 'scripts/deploy.sh']) {
    assert.equal(classifyPath(p), 'source', p);
  }
});

test('assembly: # and ; comments count, and complexity is not guessed', () => {
  const src = ['# Copyright:   Public domain.', '# Purpose: self-check', 'SELFCHK   TC    SELFLOOP   ; jump', '          CA    ZERO', '; a NASM-style comment'].join('\n');
  const r = analyzeSource(src, 'asm');
  assert.equal(r.commentLines, 3);
  assert.equal(r.codeLines, 2);
  assert.equal(r.functions, null, 'no function detection for assembly');
  assert.equal(r.decisions, null);
});

test('XXX is not a TODO marker (Apollo uses XXX.XX as a number format)', () => {
  const r = analyzeSource('# DISPLAY  XXX.XX DEG  TRUNNION\n# TODO: real one\n', 'asm');
  assert.equal(r.todos, 1);
  assert.equal(r.todoList[0].line, 2);
});

test('HTML and CSS: comments count, complexity is not guessed', () => {
  const html = ['<!doctype html>', '<!-- fee page', '     for students -->', '<html><body>', '<p>Fees</p>', '</body></html>'].join('\n');
  const r = analyzeSource(html, 'markup');
  assert.equal(r.commentLines, 2);
  assert.equal(r.codeLines, 4);
  assert.equal(r.functions, null);
  const css = analyzeSource('/* layout */\nbody { margin: 0; }\n', 'markup');
  assert.equal(css.commentLines, 1);
});

const base = {
  sample: { files: 20, codeLines: 4000, commentLines: 400, functions: 200, decisions: 500, longLines: 10, duplicationPct: 2, secrets: [], todos: 0, mixedIndentFiles: 0, structuredLines: 4000 },
  tree: { sourceFiles: 60, testFiles: 20, rootSourceFiles: 2, godFiles: 0, maxFilesInDir: 15, workflows: 1, hasDependabot: true, hasSecurityMd: false, hasLockfile: true, hasManifest: true, sensitiveFiles: [], hasLicenseFile: true, hasContributing: false, hasChangelog: false, hasDocsDir: false, primaryExt: 'js' },
  readme: { words: 400, hasSetup: true, hasCodeBlock: true },
  activity: { daysSincePush: 5, commits90: 20, contributors: 5, hasReleases: true, openIssues: 5, closedIssues: 20 },
  deps: { count: 10, manifest: 'package.json', license: 'MIT' },
  community: { stars: 100, forks: 10 },
};

test('a tiny sample cannot earn an extreme code quality score', () => {
  const big = scoreRepo(base);
  const tiny = scoreRepo({ ...base, sample: { ...base.sample, files: 1, codeLines: 300, commentLines: 30, functions: 15, decisions: 30, structuredLines: 300 } });
  assert.ok(big.scores.codeQuality >= 9, `lots of clean code: ${big.scores.codeQuality}`);
  assert.ok(tiny.scores.codeQuality <= 6.5, `one clean 300-line file: ${tiny.scores.codeQuality}`);
  assert.match(tiny.evidence.codeQuality.join(' '), /only 300 lines of code/i);
});

test('nothing to read means a neutral 5, not a free pass', () => {
  const none = scoreRepo({ ...base, sample: { ...base.sample, files: 0, codeLines: 0, commentLines: 0, functions: 0, decisions: 0, structuredLines: 0 }, tree: { ...base.tree, sourceFiles: 0, rootSourceFiles: 0, maxFilesInDir: 0 } });
  assert.equal(none.scores.codeQuality, 5);
  assert.equal(none.scores.architecture, 5);
});

test('architecture of a one- or two-file repo stays near neutral', () => {
  const one = scoreRepo({ ...base, tree: { ...base.tree, sourceFiles: 1, rootSourceFiles: 1, maxFilesInDir: 1 } });
  assert.ok(one.scores.architecture <= 6, `${one.scores.architecture}`);
  const organised = scoreRepo(base);
  assert.ok(organised.scores.architecture >= 9);
});

test('code without functions (assembly, HTML) is judged on copy-paste and readability only', () => {
  const asm = scoreRepo({ ...base, sample: { ...base.sample, functions: 0, decisions: 0, structuredLines: 0 } });
  assert.ok(asm.scores.codeQuality >= 8, `${asm.scores.codeQuality}`);
  assert.doesNotMatch(asm.evidence.codeQuality.join(' '), /branches per function/);
});
