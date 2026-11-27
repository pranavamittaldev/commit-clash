// Turns raw repo facts into eight 1-10 scores, a weighted total and fighter stats.
// Every score carries plain-English evidence so the battle commentary (and the
// person reading the result) can see why.
//
// Raw fields added after the first release (todos, mixedIndentFiles, testKinds,
// primaryExt, ci, outdated, community) are optional, so older analyses still score.

export const PARAMS = [
  { key: 'codeQuality', label: 'Code quality', stat: 'attack', statLabel: 'Attack' },
  { key: 'testing', label: 'Testing', stat: 'defense', statLabel: 'Defense' },
  { key: 'architecture', label: 'Architecture', stat: 'speed', statLabel: 'Speed' },
  { key: 'security', label: 'Security', stat: 'guard', statLabel: 'Guard' },
  { key: 'documentation', label: 'Documentation', stat: 'special', statLabel: 'Special' },
  { key: 'maintainability', label: 'Maintainability', stat: 'hp', statLabel: 'HP' },
  { key: 'dependencies', label: 'Dependencies', stat: 'stamina', statLabel: 'Stamina' },
  { key: 'community', label: 'Community', stat: null, statLabel: null }, // popularity: shown, never fights
];

export const WEIGHT_PRESETS = {
  // The default, and what fight power uses. Maintenance (a team, releases,
  // issues handled) counts as much as code quality: a small tidy repo can match
  // a big one line for line; keeping quality up for years, with many hands, is
  // what well-built projects do and individual projects rarely have yet.
  balanced: {
    label: 'Balanced',
    weights: { codeQuality: 0.2, testing: 0.2, architecture: 0.1, security: 0.15, documentation: 0.1, maintainability: 0.2, dependencies: 0.05, community: 0 },
  },
  // The original table these weights came from: code quality first.
  table: {
    label: 'Code first',
    weights: { codeQuality: 0.25, testing: 0.2, architecture: 0.15, security: 0.15, documentation: 0.1, maintainability: 0.1, dependencies: 0.05, community: 0 },
  },
  library: {
    label: 'Picking a library',
    weights: { codeQuality: 0.15, testing: 0.2, architecture: 0.05, security: 0.2, documentation: 0.1, maintainability: 0.2, dependencies: 0.05, community: 0.05 },
  },
  hackathon: {
    label: 'Hackathon judge',
    weights: { codeQuality: 0.3, testing: 0.1, architecture: 0.2, security: 0.1, documentation: 0.2, maintainability: 0.05, dependencies: 0.05, community: 0 },
  },
};

const round1 = (x) => Math.round(x * 10) / 10;
const round2 = (x) => Math.round(x * 100) / 100;
const clamp = (x) => Math.min(10, Math.max(1, x));
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const pct = (x) => `${Math.round(x * 100)}%`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Fixed bands, so scoring stays objective and repeatable.
export const thresholds = {
  complexity: (avg) => (avg < 5 ? 10 : avg <= 10 ? 7 : avg <= 15 ? 5 : 3),
  duplication: (p) => (p < 3 ? 10 : p <= 10 ? 6 : p <= 20 ? 4 : 2),
  longLinePct: (p) => (p < 1 ? 10 : p < 3 ? 8 : p < 8 ? 6 : p < 15 ? 4 : 2),
  functionLength: (n) => (n <= 20 ? 10 : n <= 40 ? 8 : n <= 60 ? 6 : n <= 100 ? 4 : 2),
  testRatio: (r, tests) => (tests === 0 ? 1 : r < 0.05 ? 3 : r < 0.15 ? 5 : r < 0.3 ? 7 : 9),
  rootFraction: (f, total) => (total < 6 ? 8 : f <= 0.1 ? 10 : f <= 0.3 ? 8 : f <= 0.5 ? 6 : 4),
  godFileShare: (f) => (f === 0 ? 10 : f < 0.05 ? 8 : f < 0.15 ? 6 : 4),
  crowding: (n) => (n <= 20 ? 10 : n <= 40 ? 8 : n <= 80 ? 6 : 4),
  readmeWords: (w) => (w === 0 ? 1 : w < 50 ? 3 : w < 200 ? 5 : w < 600 ? 7 : 8),
  commentRatio: (r) => (r >= 0.15 ? 10 : r >= 0.08 ? 8 : r >= 0.04 ? 6 : r >= 0.01 ? 4 : 2),
  recencyDays: (d) => (d <= 30 ? 10 : d <= 90 ? 8 : d <= 180 ? 6 : d <= 365 ? 4 : 2),
  commits90: (n) => (n >= 50 ? 10 : n >= 20 ? 8 : n >= 5 ? 6 : n >= 1 ? 4 : 2),
  contributors: (n) => (n >= 10 ? 10 : n >= 5 ? 8 : n >= 2 ? 6 : 3),
  issueCloseRatio: (r) => (r === null ? 7 : r >= 0.8 ? 10 : r >= 0.6 ? 8 : r >= 0.4 ? 6 : r >= 0.2 ? 4 : 2),
  depCount: (n) => (n === null ? 8 : n <= 10 ? 10 : n <= 30 ? 8 : n <= 60 ? 6 : n <= 100 ? 4 : 3),
  todoPerKloc: (n) => (n <= 1 ? 10 : n <= 3 ? 8 : n <= 6 ? 6 : n <= 10 ? 4 : 2),
  mixedIndentShare: (s) => (s === 0 ? 10 : s <= 0.1 ? 8 : s <= 0.25 ? 6 : 4),
  outdatedShare: (s) => (s === 0 ? 10 : s <= 0.1 ? 8 : s <= 0.25 ? 6 : s <= 0.5 ? 4 : 2),
  // log scale: 10 stars is a start, 1,000 is solid, 50,000+ is famous
  community: (stars, forks) => Math.min(10, Math.max(1, (1 + 1.8 * Math.log10(stars + 1) + 1 + 2.2 * Math.log10(forks + 1)) / 2)),
};

const compact = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));

function scoreCodeQuality({ sample }) {
  if (!sample.files || !sample.codeLines) return { score: 5, evidence: ['No source code it could read, so code quality sits at a neutral 5'] };
  // Lines in languages with functions (not assembly or markup). Older analyses
  // did not record this; for them every line counted.
  const structured = sample.structuredLines ?? sample.codeLines;
  const longPct = (sample.longLines / Math.max(1, sample.codeLines)) * 100;
  const dup = thresholds.duplication(sample.duplicationPct);
  const parts = [dup];
  const readParts = [thresholds.longLinePct(longPct)];
  const evidence = [];
  if (structured > 0) {
    const fns = sample.functions || Math.max(1, Math.round(structured / 50));
    const avgComplexity = 1 + sample.decisions / fns;
    const avgFnLen = structured / fns;
    parts.push(thresholds.complexity(avgComplexity));
    readParts.push(thresholds.functionLength(avgFnLen));
    evidence.push(`Average complexity about ${round1(avgComplexity)} branches per function across ${plural(sample.files, 'sampled file')}`);
    evidence.push(`Functions run about ${Math.round(avgFnLen)} lines on average; ${round1(longPct)}% of lines are over 120 characters`);
  } else {
    evidence.push(`The ${plural(sample.files, 'sampled file')} have no functions to measure (assembly or markup), so complexity is skipped; ${round1(longPct)}% of lines are over 120 characters`);
  }
  evidence.splice(1, 0, `${round1(sample.duplicationPct)}% of sampled lines are copy-pasted blocks`);
  if (sample.todos != null) {
    const perK = sample.todos / Math.max(0.001, sample.codeLines / 1000);
    readParts.push(thresholds.todoPerKloc(perK));
    evidence.push(sample.todos ? `${plural(sample.todos, 'TODO or FIXME marker')} (${round1(perK)} per 1,000 lines)` : 'No TODO or FIXME markers left in sampled code');
  }
  if (sample.mixedIndentFiles != null) {
    readParts.push(thresholds.mixedIndentShare(sample.mixedIndentFiles / sample.files));
    evidence.push(sample.mixedIndentFiles ? `${sample.mixedIndentFiles} of ${sample.files} sampled files mix tabs and spaces` : 'Indentation is consistent in every sampled file');
  }
  parts.push(mean(readParts));
  // Little code is little evidence: pull the score toward a neutral 5 until
  // about 1,500 lines have been read, so one tidy file can't score 9.5.
  const confidence = Math.min(1, sample.codeLines / 1500);
  if (confidence < 1) evidence.push(`Only ${sample.codeLines} lines of code to judge, so this score is held near 5`);
  return { score: 5 + (mean(parts) - 5) * confidence, evidence };
}

function scoreTesting({ tree, activity }) {
  const ratio = tree.testFiles / Math.max(1, tree.sourceFiles);
  let score = thresholds.testRatio(ratio, tree.testFiles);
  if (tree.workflows > 0) score += 1;
  const evidence = [
    tree.testFiles === 0
      ? 'No test files found'
      : `${plural(tree.testFiles, 'test file')} for ${plural(tree.sourceFiles, 'source file')} (${pct(ratio)})`,
    tree.workflows > 0 ? `CI: ${plural(tree.workflows, 'GitHub Actions workflow')}` : 'No CI workflows found',
  ];
  const ci = activity?.ci;
  if (ci && ci.runs >= 3) {
    const rate = ci.passed / ci.runs;
    if (rate < 0.5) score -= 2;
    else if (rate < 0.8) score -= 1;
    evidence.push(`${ci.passed} of the last ${ci.runs} CI runs passed`);
  }
  const kinds = tree.testKinds ? Object.entries(tree.testKinds).filter(([, on]) => on).map(([k]) => (k === 'e2e' ? 'end-to-end' : k)) : [];
  if (kinds.length >= 2) score += 0.5;
  if (kinds.length) evidence.push(`Kinds of tests: ${kinds.join(', ')}`);
  return { score, evidence };
}

function scoreArchitecture({ tree }) {
  const total = tree.sourceFiles;
  const rootFrac = tree.rootSourceFiles / Math.max(1, total);
  const godShare = tree.godFiles / Math.max(1, total);
  const isGo = tree.primaryExt === 'go';
  if (!total) return { score: 5, evidence: ['No source files it could recognise, so architecture sits at a neutral 5'] };
  const raw = mean([isGo ? 10 : thresholds.rootFraction(rootFrac, total), thresholds.godFileShare(godShare), thresholds.crowding(tree.maxFilesInDir)]);
  // Structure only shows once there is something to structure: a 1-file repo
  // is not "well organised", it is too small to tell. Full weight from 10 files.
  const confidence = Math.min(1, total / 10);
  const evidence = [
    isGo ? 'Go keeps its main package in the root folder, so root files are not counted against it'
      : `${pct(rootFrac)} of source files sit loose in the root folder`,
    tree.godFiles ? `${plural(tree.godFiles, 'giant file')} over 40 KB` : 'No giant files over 40 KB',
    `The busiest folder holds ${plural(tree.maxFilesInDir, 'source file')}`,
  ];
  if (confidence < 1) evidence.push(`Only ${plural(total, 'source file')}, too few to judge structure, so this score is held near 5`);
  return { score: 5 + (raw - 5) * confidence, evidence };
}

function scoreSecurity({ sample, tree }) {
  const evidence = [];
  let score = 9;
  if (tree.hasSecurityMd) { score += 1; evidence.push('Has a SECURITY.md policy'); }
  if (!tree.hasDependabot) { score -= 1; evidence.push('No Dependabot or Renovate config'); } else evidence.push('Dependabot or Renovate keeps dependencies patched');
  if (tree.hasManifest && !tree.hasLockfile) { score -= 1; evidence.push('Dependencies are not locked (no lockfile)'); }
  if (sample.secrets.length) {
    // A generic "apiKey = ..." match is often a public or sample value; a pattern
    // with a known format (AWS, GitHub, private key) is far likelier to be real.
    const generic = sample.secrets.filter((s) => s.kind === 'Hard-coded credential').length;
    score -= Math.min(6, 3 * (sample.secrets.length - generic)) + Math.min(3, generic);
    const kinds = [...new Set(sample.secrets.map((s) => s.kind))].join(', ');
    evidence.push(`Possible committed secrets: ${plural(sample.secrets.length, 'finding')} (${kinds})`);
  } else {
    evidence.push(`No secrets found in ${plural(sample.secretFiles ?? sample.files, 'scanned file')}`);
  }
  if (tree.sensitiveFiles.length) {
    score -= 3;
    evidence.push(`Sensitive files committed: ${tree.sensitiveFiles.slice(0, 3).join(', ')}`);
  }
  return { score, evidence };
}

function scoreDocumentation({ readme, tree, sample }) {
  let readmeScore = thresholds.readmeWords(readme.words);
  if (readme.words) readmeScore += (readme.hasSetup ? 1 : 0) + (readme.hasCodeBlock ? 1 : 0);
  const extras = [tree.hasLicenseFile && 'license', tree.hasContributing && 'contributing guide', tree.hasChangelog && 'changelog', tree.hasDocsDir && 'docs folder'].filter(Boolean);
  const extrasScore = Math.min(10, 2 + 2 * extras.length);
  const ratio = sample.commentLines / Math.max(1, sample.codeLines + sample.commentLines);
  const commentScore = sample.files ? thresholds.commentRatio(ratio) : 5;
  return {
    score: 0.5 * Math.min(10, readmeScore) + 0.25 * extrasScore + 0.25 * commentScore,
    evidence: [
      readme.words ? `README: ${readme.words} words${readme.hasSetup ? ', with setup steps' : ', no setup section'}${readme.hasCodeBlock ? ' and code examples' : ''}` : 'No README',
      extras.length ? `Has a ${extras.join(', ')}` : 'No license, contributing guide, changelog or docs folder',
      sample.files ? `${pct(ratio)} of sampled lines are comments or docstrings` : 'No code sampled for comments',
    ],
  };
}

function scoreMaintainability({ activity }) {
  const { daysSincePush, commits90, contributors, hasReleases, openIssues, closedIssues } = activity;
  const totalIssues = (openIssues ?? 0) + (closedIssues ?? 0);
  const closeRatio = closedIssues === null || totalIssues === 0 ? null : closedIssues / totalIssues;
  return {
    score: mean([
      thresholds.recencyDays(daysSincePush), thresholds.commits90(commits90), thresholds.contributors(contributors),
      hasReleases ? 10 : 5, thresholds.issueCloseRatio(closeRatio),
    ]),
    evidence: [
      `Last push ${daysSincePush === 0 ? 'today' : `${plural(daysSincePush, 'day')} ago`}; ${commits90 >= 100 ? '100+' : commits90} commits in the last 90 days`,
      `${contributors >= 100 ? '100+' : contributors} contributor${contributors === 1 ? ' (bus factor of one)' : 's'}`,
      hasReleases ? 'Ships tagged releases' : 'No releases or tags',
      closeRatio === null ? 'No issue history to judge' : `${pct(closeRatio)} of ${totalIssues} issues closed`,
    ],
  };
}

function scoreDependencies({ deps, tree }) {
  const parts = [thresholds.depCount(deps.count)];
  const evidence = [deps.count === null ? 'No dependency manifest found' : `${deps.count} ${deps.count === 1 ? 'dependency' : 'dependencies'} in ${deps.manifest}`];
  if (tree.hasManifest) { parts.push(tree.hasLockfile ? 10 : 5); evidence.push(tree.hasLockfile ? 'Versions pinned by a lockfile' : 'No lockfile'); }
  parts.push(deps.license ? 10 : 3);
  evidence.push(deps.license ? `License: ${deps.license}` : 'No license, so nobody may legally reuse it');
  const old = deps.outdated;
  if (old && old.checked > 0) {
    parts.push(thresholds.outdatedShare(old.behind / old.checked));
    evidence.push(old.behind
      ? `${old.behind} of ${old.checked} checked dependencies ${old.behind === 1 ? "is" : "are"} a major version or more behind (${old.names.slice(0, 3).join(', ')}${old.behind > 3 ? ' and more' : ''})`
      : `All ${old.checked} checked dependencies are on their latest major version`);
  }
  return { score: mean(parts), evidence };
}

function scoreCommunity({ community }) {
  if (!community) return { score: 5, evidence: ['No popularity data, so community sits at a neutral 5'] };
  const { stars, forks } = community;
  return {
    score: thresholds.community(stars, forks),
    evidence: [`${compact(stars)} ${stars === 1 ? 'star' : 'stars'} and ${compact(forks)} ${forks === 1 ? 'fork' : 'forks'}`],
  };
}

const SCORERS = {
  codeQuality: scoreCodeQuality, testing: scoreTesting, architecture: scoreArchitecture, security: scoreSecurity,
  documentation: scoreDocumentation, maintainability: scoreMaintainability, dependencies: scoreDependencies,
  community: scoreCommunity,
};

export function scoreRepo(raw) {
  const scores = {}, evidence = {};
  for (const { key } of PARAMS) {
    const r = SCORERS[key](raw);
    scores[key] = round1(clamp(r.score));
    evidence[key] = r.evidence;
  }
  return { scores, evidence };
}

export function weightedTotal(scores, weights) {
  return round2(PARAMS.reduce((s, { key }) => s + (weights[key] ? weights[key] * (scores[key] ?? 0) : 0), 0));
}

export function toFighter(scores) {
  return {
    hp: Math.round(100 + scores.maintainability * 10),
    attack: Math.round(scores.codeQuality * 10),
    defense: Math.round(scores.testing * 10),
    speed: Math.round(scores.architecture * 10),
    guard: Math.round(scores.security * 10),
    special: Math.round(scores.documentation * 10),
    stamina: Math.round(scores.dependencies * 10),
    // The overall (balanced) score. It scales HP and every blow, so the fight
    // follows the overall verdict and the stats above decide how it plays out.
    power: weightedTotal(scores, WEIGHT_PRESETS.balanced.weights),
  };
}
