// Gathers the raw facts for one repo from GitHub, then scores them.
// About 8 API calls per repo plus raw file downloads (which don't count
// against the API rate limit). Results are cached on disk for 6 hours.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { api, raw, mapLimit, GitHubError, getToken } from './github.js';
import { downloadAndRead } from './fullscan.js';
import {
  parseRepo, classifyPath, extOf, LANG_BY_EXT, analyzeSource, findSecrets,
  countDependencies, analyzeReadme, MANIFESTS, LOCKFILES, detectTestKinds, duplicateBlocks, untestedFiles, secretScanTargets,
} from './metrics.js';
import { checkOutdated } from './outdated.js';
import { buildFindings } from './findings.js';
import { buildArmor } from './armor.js';
import { scoreRepo, toFighter } from './scoring.js';

const CACHE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '.cache');
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_VERSION = 13; // bump when the analysis gathers new facts
const SAMPLE_SIZE = 20;
const GOD_FILE_BYTES = 40_000;  // when only sizes are known
const GOD_FILE_LINES = 1_000;   // when the file was read
const DAY = 24 * 60 * 60 * 1000;

const inflight = new Map();

export function analyzeRepo(input, { fresh = false } = {}) {
  const parsed = parseRepo(input);
  if (!parsed) return Promise.reject(new GitHubError(`"${input}" is not a GitHub repo. Use owner/name or a github.com link.`, 400));
  const key = `${parsed.owner}/${parsed.repo}`.toLowerCase();
  if (!inflight.has(key)) {
    inflight.set(key, run(parsed, key, fresh).finally(() => inflight.delete(key)));
  }
  return inflight.get(key);
}

async function run({ owner, repo }, key, fresh) {
  const file = join(CACHE_DIR, `${key.replace('/', '__')}.v${CACHE_VERSION}.json`);
  if (!fresh) {
    try {
      const cached = JSON.parse(await readFile(file, 'utf8'));
      if (Date.now() - Date.parse(cached.analyzedAt) < CACHE_TTL_MS) return { ...cached, cached: true };
    } catch { /* no cache yet */ }
  }
  const result = await collect(owner, repo);
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(file, JSON.stringify(result));
  return { ...result, cached: false };
}

function summarizeTree(entries) {
  const blobs = entries.filter((e) => e.type === 'blob');
  const paths = new Set(blobs.map((b) => b.path));
  const has = (re) => blobs.some((b) => re.test(b.path));
  let source = [];
  const tests = [], examples = [];
  for (const b of blobs) {
    const kind = classifyPath(b.path);
    if (kind === 'source') source.push(b);
    else if (kind === 'test') tests.push(b);
    else if (kind === 'example') examples.push(b);
  }
  // A repo that is nothing but a docs site or a set of examples is judged on those.
  const useExamples = !source.length && examples.length > 0;
  if (useExamples) source = examples;
  const perDir = new Map();
  for (const s of source) {
    const dir = s.path.includes('/') ? s.path.slice(0, s.path.lastIndexOf('/')) : '.';
    perDir.set(dir, (perDir.get(dir) || 0) + 1);
  }
  const langCounts = {};
  for (const s of source) {
    const lang = extOf(s.path);
    langCounts[lang] = (langCounts[lang] || 0) + 1;
  }
  const manifest = MANIFESTS.find((m) => paths.has(m)) || null;
  const primaryExt = Object.entries(langCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  const busiest = [...perDir.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    source, tests, langCounts, manifest, useExamples,
    busiestDir: busiest ? { dir: busiest[0] === '.' ? 'The root folder' : busiest[0], count: busiest[1] } : null,
    giantFiles: source.filter((s) => s.size > GOD_FILE_BYTES).sort((a, b) => b.size - a.size).slice(0, 3)
      .map((s) => ({ path: s.path, kb: Math.round(s.size / 1024) })),
    summary: {
      totalFiles: blobs.length,
      sourceFiles: source.length,
      testFiles: tests.length,
      rootSourceFiles: source.filter((s) => !s.path.includes('/')).length,
      godFiles: source.filter((s) => s.size > GOD_FILE_BYTES).length,
      maxFilesInDir: Math.max(0, ...perDir.values()),
      workflows: blobs.filter((b) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(b.path)).length,
      hasDependabot: has(/^(\.github\/dependabot\.ya?ml|renovate\.json5?|\.renovaterc(\.json)?|\.github\/renovate\.json5?)$/),
      hasSecurityMd: has(/^(\.github\/|docs\/)?SECURITY\.md$/i),
      hasLockfile: LOCKFILES.some((l) => paths.has(l)),
      hasManifest: Boolean(manifest),
      sensitiveFiles: blobs
        .map((b) => b.path)
        .filter((p) => !/(^|\/)(tests?|__tests__|spec|fixtures?|testdata|examples?|samples?|docs?)\//i.test(p)) // fixtures are not leaks
        .filter((p) => (/(^|\/)\.env(\.[\w-]+)?$/.test(p) && !/\.(example|sample|template|dist|defaults?)$/.test(p) && !/\.env\.(test|ci)$/.test(p))
          || /(^|\/)(id_rsa|id_dsa|id_ecdsa|id_ed25519)$/.test(p) || /\.(pem|p12|pfx)$/.test(p)),
      hasLicenseFile: has(/^(LICENSE|LICENCE|COPYING)(\.[a-z]+)?$/i),
      hasContributing: has(/^(\.github\/|docs\/)?CONTRIBUTING(\.[a-z]+)?$/i),
      hasChangelog: has(/^(CHANGELOG|CHANGES|HISTORY|RELEASES)(\.[a-z]+)?$/i),
      hasDocsDir: has(/^(docs?|documentation|website)\//i),
      truncated: false,
      primaryExt,
      testKinds: detectTestKinds(tests.map((t) => t.path)),
    },
  };
}

function pickSample(source, size = SAMPLE_SIZE) {
  const candidates = source.filter((s) => s.size >= 200 && s.size <= 150_000).sort((a, b) => b.size - a.size);
  if (candidates.length <= size) return candidates;
  // Spread across the size range instead of only the biggest files.
  const step = candidates.length / size;
  return Array.from({ length: size }, (_, i) => candidates[Math.floor(i * step)]);
}

// Counts up to 100 items. Returns `fallback` when GitHub refuses the list
// (it won't list contributors for enormous histories, for instance).
// Returns { code: [{path,text}], other: [{path,text}], mode }. `code` is source
// files for the metrics; `other` is small text files read only for secrets.
async function readCode(full, branch, entries, source, useExamples = false) {
  const isCode = (path) => { const k = classifyPath(path); return k === 'source' || (useExamples && k === 'example'); };
  const sourcePaths = new Set(source.map((s) => s.path));
  const scanPaths = new Set(secretScanTargets(entries, sourcePaths, 400).map((b) => b.path));
  try {
    const t = await downloadAndRead(full, branch, getToken(), {
      want: (path, size) => (isCode(path) && size <= 1_000_000) || scanPaths.has(path),
      maxBytes: 80e6,
      timeoutMs: 75_000,
    });
    const code = t.files.filter((f) => isCode(f.path));
    if (code.length || !source.length) {
      return { code, other: t.files.filter((f) => !isCode(f.path)), mode: t.complete ? 'full' : 'partial' };
    }
  } catch { /* fall back to sampling below */ }
  const sample = pickSample(source, 60);
  const extra = secretScanTargets(entries, new Set(sample.map((s) => s.path)));
  const texts = await mapLimit([...sample, ...extra], 8, (f) => raw(full, branch, f.path).catch(() => null));
  const code = [], other = [];
  texts.forEach((text, i) => {
    if (text == null) return;
    (i < sample.length ? code : other).push({ path: (i < sample.length ? sample[i] : extra[i - sample.length]).path, text });
  });
  return { code, other, mode: 'sample' };
}

async function count(path, fallback = 0) {
  try {
    const list = await api(path, { allow404: true });
    return Array.isArray(list) ? list.length : 0;
  } catch (err) {
    if (err.status === 429) throw err; // a real rate limit should surface
    return fallback;
  }
}

async function searchCount(q) {
  try {
    const r = await api(`/search/issues?q=${encodeURIComponent(q)}&per_page=1`);
    return r.total_count;
  } catch {
    return null; // search has its own tight rate limit; missing it is not fatal
  }
}

async function collect(owner, repo) {
  const info = await api(`/repos/${owner}/${repo}`).catch((err) => {
    if (err.status === 404) throw new GitHubError(`Can't find github.com/${owner}/${repo}. Check the name, or it may be private.`, 404);
    throw err;
  });
  const full = info.full_name;
  const branch = info.default_branch;
  const since = new Date(Date.now() - 90 * DAY).toISOString();

  const [treeRes, readmeText, commits90, contributors, releases, tags, openIssues, closedIssues, runs] = await Promise.all([
    api(`/repos/${full}/git/trees/${encodeURIComponent(branch)}?recursive=1`, { allow404: true }),
    api(`/repos/${full}/readme`, { accept: 'application/vnd.github.raw+json', allow404: true }),
    count(`/repos/${full}/commits?since=${since}&per_page=100`),
    count(`/repos/${full}/contributors?per_page=100&anon=1`, 100),
    count(`/repos/${full}/releases?per_page=1`),
    count(`/repos/${full}/tags?per_page=1`),
    searchCount(`repo:${full} type:issue state:open`),
    searchCount(`repo:${full} type:issue state:closed`),
    api(`/repos/${full}/actions/runs?branch=${encodeURIComponent(branch)}&status=completed&per_page=20&exclude_pull_requests=true`, { allow404: true }).catch(() => null),
  ]);

  const entries = treeRes?.tree || [];
  const { source, tests, langCounts, manifest, summary, busiestDir, giantFiles, useExamples } = summarizeTree(entries);
  summary.truncated = Boolean(treeRes?.truncated);

  // Read the code. Normally the whole repo, from one tarball; a repo too big for
  // the byte budget or the deadline is read as far as it fits ('partial'); if the
  // download fails, a spread-out sample of files is fetched one by one ('sample').
  const { code: codeRead, other: otherRead, mode } = await readCode(full, branch, entries, source, useExamples);
  const agg = {
    files: 0, codeLines: 0, commentLines: 0, functions: 0, decisions: 0, longLines: 0, duplicationPct: 0, secrets: [],
    todos: 0, mixedIndentFiles: 0, paths: [], linesRead: 0, secretFiles: 0, structuredLines: 0,
    coverage: { mode, sourceFiles: source.length, filesRead: 0 },
  };
  const codeFiles = [];
  const perFile = [];
  for (const f of [...codeRead, ...otherRead]) {
    agg.secretFiles++;
    agg.secrets.push(...findSecrets(f.text, f.path));
  }
  for (const { path, text } of codeRead) {
    const lines = text.split('\n');
    if (text.length / Math.max(1, lines.length) > 200) continue; // minified, skip
    const r = analyzeSource(text, LANG_BY_EXT[extOf(path)]);
    agg.files++;
    agg.codeLines += r.codeLines;
    agg.commentLines += r.commentLines;
    if (r.functions !== null) { // assembly and markup have no functions to count
      agg.functions += r.functions;
      agg.decisions += r.decisions;
      agg.structuredLines += r.codeLines;
    }
    agg.longLines += r.longLines;
    agg.todos += r.todos;
    if (r.mixedIndent) agg.mixedIndentFiles++;
    codeFiles.push({ path, text });
    perFile.push({ path, totalLines: lines.length, ...r });
    agg.paths.push(path);
    agg.linesRead += lines.length;
  }
  agg.coverage.filesRead = agg.files;
  const dup = duplicateBlocks(codeFiles);
  agg.duplicationPct = dup.percent;

  // With every file read, a giant file is judged by its length, not its bytes.
  let giants = giantFiles;
  if (mode !== 'sample') {
    const big = perFile.filter((p) => p.totalLines > GOD_FILE_LINES).sort((a, b) => b.totalLines - a.totalLines);
    summary.godFiles = big.length;
    giants = big.slice(0, 3).map((p) => ({ path: p.path, lines: p.totalLines, kb: Math.round((source.find((s) => s.path === p.path)?.size || 0) / 1024) }));
  }

  const manifestText = manifest ? await raw(full, branch, manifest) : null;
  const outdated = manifestText ? await checkOutdated(manifest, manifestText) : null;
  const finished = (runs?.workflow_runs || []).filter((r) => ['success', 'failure', 'timed_out', 'startup_failure'].includes(r.conclusion));
  const ci = finished.length ? { runs: finished.length, passed: finished.filter((r) => r.conclusion === 'success').length } : null;
  const lastFail = finished.find((r) => r.conclusion !== 'success');
  const ciFail = lastFail ? { name: lastFail.name || 'CI', date: String(lastFail.created_at || '').slice(0, 10) } : null;
  const daysSincePush = Math.max(0, Math.floor((Date.now() - Date.parse(info.pushed_at)) / DAY));

  const rawFacts = {
    sample: agg,
    tree: summary,
    readme: analyzeReadme(readmeText),
    activity: { daysSincePush, commits90, contributors, hasReleases: releases > 0 || tags > 0, openIssues, closedIssues, ci },
    deps: {
      count: manifestText ? countDependencies(manifest, manifestText) : null,
      manifest,
      outdated,
      license: info.license && info.license.spdx_id !== 'NOASSERTION' ? info.license.spdx_id : (summary.hasLicenseFile ? 'custom' : null),
    },
  };
  rawFacts.community = { stars: info.stargazers_count, forks: info.forks_count };
  const { scores, evidence } = scoreRepo(rawFacts);
  const findings = buildFindings({
    perFile: perFile.map(({ path, codeLines, commentLines, functions, decisions, todoList, longest, mixedIndent }) =>
      ({ path, codeLines, commentLines, functions, decisions, todoList, longest, mixedIndent })),
    dupBlocks: dup.blocks,
    secrets: agg.secrets,
    sensitiveFiles: summary.sensitiveFiles,
    untested: untestedFiles(source, tests.map((t) => t.path)),
    giantFiles: giants,
    busiestDir,
    rootLoose: summary.rootSourceFiles,
    isGo: summary.primaryExt === 'go',
    tree: summary,
    readme: rawFacts.readme,
    activity: { ...rawFacts.activity, ciFail },
    outdated,
  });
  const topLangs = Object.entries(langCounts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([ext, n]) => ({ ext, files: n }));

  return {
    repo: {
      fullName: full, owner: info.owner.login, name: info.name, url: info.html_url, description: info.description,
      stars: info.stargazers_count, forks: info.forks_count, language: info.language, avatar: info.owner.avatar_url,
      defaultBranch: branch, archived: info.archived, topLangs,
    },
    raw: rawFacts,
    scores,
    evidence,
    findings,
    fighter: {
      ...toFighter(scores),
      parts: buildArmor({ perFile, findings, tree: summary, activity: rawFacts.activity, deps: rawFacts.deps, secrets: agg.secrets }),
    },
    analyzedAt: new Date().toISOString(),
  };
}
