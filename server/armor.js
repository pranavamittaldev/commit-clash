// Breakable armour. A repo's most severe real weaknesses become armour pieces
// on its fighter: they crack when hit, take extra damage, and shatter, costing
// the fighter a stat for the rest of the bout. Durability is how many hits a
// piece survives; the worse the weakness, the more brittle the piece.
//
//   shield    architecture   giant files (1,000+ lines) holding a big share of the code
//   helmet    testing        no tests at all, or CI failing most runs
//   gauntlets dependencies   a large share of packages a major version behind
//   mask      security       a likely-real secret (AWS, GitHub, Slack, Stripe, private key)
//
// Each piece carries the finding it stands for, so commentary, taunts and the
// autopsy can name the file.

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const GOD_LINES = 1000;

export function buildArmor({ perFile = [], findings = {}, tree = {}, activity = {}, deps = {}, secrets = [] }) {
  const parts = [];

  // Shield: how much of the code lives in god files, or one monster file.
  const totalLines = perFile.reduce((s, p) => s + (p.totalLines || 0), 0);
  const gods = perFile.filter((p) => p.totalLines > GOD_LINES).sort((a, b) => b.totalLines - a.totalLines);
  if (gods.length && totalLines) {
    const share = gods.reduce((s, p) => s + p.totalLines, 0) / totalLines;
    const biggest = gods[0];
    if (share >= 0.15 || (biggest.totalLines >= 2000 && share >= 0.03)) {
      const finding = (findings.architecture || []).find((f) => f.tag === 'giant' && f.file === biggest.path)
        || { tag: 'giant', file: biggest.path, lines: biggest.totalLines, text: `${biggest.path} is ${biggest.totalLines.toLocaleString('en-US')} lines long in one file` };
      parts.push({ kind: 'shield', param: 'architecture', durability: clamp(Math.round(6 - 6 * share), 2, 6), severity: Math.min(0.9, 0.4 + share * 0.5), finding });
    }
  }

  // Helmet: nothing tests the code, or the tests that exist keep failing.
  const testing = findings.testing || [];
  if (!tree.testFiles) {
    const finding = testing.find((f) => f.tag === 'notests') || { tag: 'notests', text: 'There is not a single test file in the repo' };
    parts.push({ kind: 'helmet', param: 'testing', durability: 2, severity: 0.9, finding });
  } else if (activity.ci && activity.ci.runs >= 3 && activity.ci.passed / activity.ci.runs < 0.5) {
    const finding = testing.find((f) => f.tag === 'cifail') || { tag: 'cifail', text: `${activity.ci.runs - activity.ci.passed} of the last ${activity.ci.runs} CI runs failed` };
    parts.push({ kind: 'helmet', param: 'testing', durability: 3, severity: 0.6, finding });
  }

  // Gauntlets: dependencies left behind.
  const old = deps.outdated;
  if (old && old.checked >= 3 && old.behind / old.checked >= 0.3) {
    const share = old.behind / old.checked;
    const finding = (findings.dependencies || []).find((f) => f.tag === 'outdated')
      || { tag: 'outdated', text: `${old.behind} of ${old.checked} packages are a major version behind` };
    parts.push({ kind: 'gauntlets', param: 'dependencies', durability: share >= 0.5 ? 3 : 4, severity: Math.min(0.8, share), finding });
  }

  // Mask: a secret with a known, specific format (generic matches are too noisy).
  const real = secrets.find((s) => s.kind !== 'Hard-coded credential');
  if (real) {
    const finding = (findings.security || []).find((f) => f.tag === 'secret' && f.file === real.file && f.line === real.line)
      || { tag: 'secret', kind: real.kind, file: real.file, line: real.line, text: `Possible ${real.kind} in ${real.file} at line ${real.line}` };
    parts.push({ kind: 'mask', param: 'security', durability: 2, severity: 0.95, finding });
  }

  return parts
    .sort((a, b) => b.severity - a.severity)
    .slice(0, 3)
    .map(({ severity, ...p }) => ({ id: p.kind, ...p }));
}
