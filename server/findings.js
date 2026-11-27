// Weak spots with an address. Where scoring.js says "4% of lines are copy-pasted",
// this says where: "9 lines in src/app.js at line 40 are copy-pasted in
// src/util.js at line 3". The fight quotes these when a repo gets hit, so every
// blow has a reason a developer can go and look at, and the fighters' trash
// talk is built from them.
//
// Each finding is { tag, text, file?, line?, ...data }. Text is a sentence
// without a full stop; tag and data let the taunts say it their own way.

export const HIT_LABELS = {
  security: 'Security breached',
  testing: 'No test cover',
  codeQuality: 'Messy code',
  architecture: 'Shaky structure',
  documentation: 'Undocumented',
  maintainability: 'Neglected',
  dependencies: 'Stale dependency',
};

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const quote = (s) => (s ? ` (“${s}”)` : '');

export function buildFindings(input) {
  const {
    perFile = [], dupBlocks = [], secrets = [], sensitiveFiles = [], untested = [], giantFiles = [],
    busiestDir = null, rootLoose = 0, isGo = false, tree = {}, readme = {}, activity = {}, outdated = null,
  } = input;
  const f = { security: [], testing: [], codeQuality: [], architecture: [], documentation: [], maintainability: [], dependencies: [] };

  // ---- security
  for (const s of secrets.slice(0, 4)) {
    f.security.push({ tag: 'secret', text: `Possible ${s.kind} in ${s.file} at line ${s.line}`, file: s.file, line: s.line, kind: s.kind });
  }
  for (const p of sensitiveFiles.slice(0, 2)) f.security.push({ tag: 'sensitive', text: `${p} is committed to the repo`, file: p });
  if (tree.hasManifest && !tree.hasLockfile) f.security.push({ tag: 'nolock', text: 'No lockfile, so any install can pull in a different version' });
  if (tree.hasDependabot === false) f.security.push({ tag: 'nodependabot', text: 'Nobody (no Dependabot or Renovate) is watching for vulnerable dependencies' });

  // ---- code quality
  const todos = perFile.flatMap((p) => (p.todoList || []).map((t) => ({ ...t, path: p.path })));
  for (const t of todos.slice(0, 3)) {
    f.codeQuality.push({ tag: 'todo', text: `TODO left in ${t.path} at line ${t.line}${quote(t.text)}`, file: t.path, line: t.line });
  }
  for (const b of dupBlocks.slice(0, 2)) {
    f.codeQuality.push({
      tag: 'dup', text: `${b.lines} lines in ${b.a.path} at line ${b.a.line} are copy-pasted in ${b.b.path} at line ${b.b.line}`,
      file: b.a.path, line: b.a.line, other: b.b.path, lines: b.lines,
    });
  }
  const branchy = perFile
    .filter((p) => p.functions >= 3)
    .map((p) => ({ ...p, avg: 1 + p.decisions / p.functions }))
    .sort((a, b) => b.avg - a.avg)[0];
  if (branchy && branchy.avg >= 8) {
    f.codeQuality.push({ tag: 'branchy', text: `${branchy.path} averages ${Math.round(branchy.avg)} branches per function`, file: branchy.path, n: Math.round(branchy.avg) });
  }
  const longest = perFile.filter((p) => p.longest).sort((a, b) => b.longest.length - a.longest.length)[0];
  if (longest) {
    f.codeQuality.push({ tag: 'longline', text: `${longest.path} line ${longest.longest.line} runs ${longest.longest.length} characters`, file: longest.path, line: longest.longest.line, length: longest.longest.length });
  }
  const mixed = perFile.find((p) => p.mixedIndent);
  if (mixed) f.codeQuality.push({ tag: 'mixed', text: `${mixed.path} mixes tabs and spaces`, file: mixed.path });

  // ---- testing
  if (!tree.testFiles) f.testing.push({ tag: 'notests', text: 'There is not a single test file in the repo' });
  for (const p of untested.slice(0, 3)) f.testing.push({ tag: 'untested', text: `${p} has no test file named after it`, file: p });
  const ci = activity.ci;
  if (ci && ci.runs >= 3 && ci.passed < ci.runs) {
    const failed = ci.runs - ci.passed;
    const latest = activity.ciFail ? ` (latest: ${activity.ciFail.name} on ${activity.ciFail.date})` : '';
    f.testing.push({ tag: 'cifail', text: `${failed} of the last ${ci.runs} CI runs failed${latest}`, failed });
  }
  if (tree.workflows === 0) f.testing.push({ tag: 'noci', text: 'No CI, so nothing runs the tests on each push' });

  // ---- architecture
  for (const g of giantFiles.slice(0, 2)) {
    f.architecture.push({
      tag: 'giant', file: g.path, kb: g.kb, lines: g.lines,
      text: g.lines ? `${g.path} is ${g.lines.toLocaleString('en-US')} lines long in one file` : `${g.path} is ${g.kb} KB in one file`,
    });
  }
  if (busiestDir && busiestDir.count > 40) {
    f.architecture.push({ tag: 'crowd', text: `${busiestDir.dir} holds ${busiestDir.count} source files in one folder`, file: busiestDir.dir, n: busiestDir.count });
  }
  if (!isGo && rootLoose >= 8) f.architecture.push({ tag: 'rootloose', text: `${rootLoose} source files sit loose in the root folder`, n: rootLoose });

  // ---- documentation
  const silent = perFile.filter((p) => p.codeLines >= 100 && p.commentLines === 0).sort((a, b) => b.codeLines - a.codeLines);
  for (const p of silent.slice(0, 2)) {
    f.documentation.push({ tag: 'silent', text: `${p.path} has ${p.codeLines} lines and not one comment`, file: p.path, lines: p.codeLines });
  }
  if (!readme.words) f.documentation.push({ tag: 'noreadme', text: 'There is no README' });
  else if (readme.words < 100) f.documentation.push({ tag: 'shortreadme', text: `The README is only ${plural(readme.words, 'word')} long`, words: readme.words });
  if (readme.words && !readme.hasSetup) f.documentation.push({ tag: 'nosetup', text: 'The README never says how to install or run it' });
  if (tree.hasLicenseFile === false) f.documentation.push({ tag: 'nolicense', text: 'No LICENSE file, so nobody may legally reuse it' });

  // ---- maintainability
  if (activity.daysSincePush > 180) f.maintainability.push({ tag: 'stale', text: `Last push was ${activity.daysSincePush} days ago`, days: activity.daysSincePush });
  if (activity.commits90 === 0) f.maintainability.push({ tag: 'idle', text: 'No commits at all in the last 90 days' });
  if (activity.contributors === 1) f.maintainability.push({ tag: 'bus', text: 'One contributor, so a bus factor of one' });
  if (activity.openIssues >= 50) f.maintainability.push({ tag: 'issues', text: `${plural(activity.openIssues, 'issue')} still open`, n: activity.openIssues });

  // ---- dependencies
  for (const d of (outdated?.details || []).slice(0, 4)) {
    f.dependencies.push({ tag: 'outdated', text: `${d.name} is pinned at ${d.spec}; the latest is ${d.latest}`, name: d.name, spec: d.spec, latest: d.latest });
  }

  return f;
}
