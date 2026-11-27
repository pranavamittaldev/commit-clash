// Pure, offline code metrics. Everything here works on strings so it can be
// unit-tested without GitHub. These are deliberately lightweight stand-ins for
// heavier tools (radon/lizard for complexity, jscpd for duplication, gitleaks
// for secrets): good enough to rank two repos, not a full static analysis.

// ---------- repo input ----------

export function parseRepo(input) {
  if (typeof input !== 'string') return null;
  let s = input.trim().replace(/\/+$/, '');
  if (!s) return null;
  s = s.replace(/^(https?:\/\/)?(www\.)?/i, '');
  let parts = s.split('/');
  if (parts[0].includes('.')) {           // a host: only github.com is ours
    if (parts[0].toLowerCase() !== 'github.com') return null;
    parts = parts.slice(1);
  }
  if (parts.length < 2) return null;
  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/, '');
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(owner)) return null;
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(repo)) return null;
  return { owner, repo };
}

// ---------- file classification ----------

export const LANG_BY_EXT = {
  js: 'js', jsx: 'js', mjs: 'js', cjs: 'js', ts: 'js', tsx: 'js', vue: 'js', svelte: 'js',
  py: 'py', rb: 'rb', go: 'go', rs: 'rs', php: 'php', kt: 'kt', kts: 'kt', swift: 'swift', scala: 'scala',
  java: 'c', c: 'c', h: 'c', cc: 'c', cpp: 'c', cxx: 'c', hpp: 'c', cs: 'c', dart: 'c', m: 'c',
  ex: 'rb', exs: 'rb', lua: 'lua',
  // No functions to measure, but still code: judged on copy-paste, readability and comments.
  agc: 'asm', s: 'asm', asm: 'asm', nasm: 'asm', inc: 'asm',
  html: 'markup', htm: 'markup', css: 'markup', scss: 'markup', sass: 'markup', less: 'markup',
  sh: 'sh', bash: 'sh', zsh: 'sh',
};

const IGNORED_DIR = /(^|\/)(node_modules|vendor|vendors|third_party|third-party|external|dist|build|out|target|\.next|\.nuxt|coverage|__pycache__|\.venv|venv|env|bower_components|Pods|generated|\.yarn|site-packages|migrations)\//i;
const IGNORED_FILE = /(\.min\.(js|css)$|\.d\.ts$|\.pb\.go$|_pb2\.py$|\.bundle\.js$|\.generated\.\w+$)/i;
const TEST_DIR = /(^|\/)(tests?|__tests__|spec|specs|testing|e2e|cypress)\//i;
// Code that ships with a project but is not the product: docs and tutorial
// snippets (deliberately repetitive), generated fixtures, demos, benchmarks.
const EXAMPLE_DIR = /(^|\/)(docs?|docs?_src|documentation|examples?|samples?|tutorials?|demos?|fixtures?|benchmarks?|bench|sandbox|playground)\//i;
const TEST_FILE = /([._-](test|spec|e2e)\.[a-z]+$|(^|\/)(tests?|specs?)\.[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py|rb|exs?)$|Tests?\.(java|kt|cs|swift)$|_spec\.rb$)/;

export function extOf(path) {
  const m = /\.([A-Za-z0-9]+)$/.exec(path);
  return m ? m[1].toLowerCase() : '';
}

export function classifyPath(path) {
  if (IGNORED_DIR.test(path) || IGNORED_FILE.test(path)) return 'ignored';
  const isCode = Boolean(LANG_BY_EXT[extOf(path)]);
  if (!isCode) return 'other';
  if (TEST_DIR.test(path) || TEST_FILE.test(path)) return 'test';
  if (EXAMPLE_DIR.test(path)) return 'example';
  return 'source';
}

// ---------- per-file analysis ----------

const HASH_COMMENT_LANGS = new Set(['py', 'rb', 'sh', 'asm']);
// Languages with no function syntax worth counting: complexity is skipped, not guessed.
const UNSTRUCTURED_LANGS = new Set(['asm', 'markup']);

const DECISIONS = {
  js: /\b(?:if|for|while|case|catch)\b|&&|\|\||\?\?/g,
  py: /\b(?:if|elif|for|while|except|and|or|case)\b/g,
  rb: /\b(?:if|elsif|unless|while|until|for|when|rescue|and|or)\b|&&|\|\|/g,
  go: /\b(?:if|for|case|select)\b|&&|\|\|/g,
  rs: /\b(?:if|for|while|loop|match)\b|&&|\|\|/g,
  default: /\b(?:if|for|while|case|catch|when|guard)\b|&&|\|\|/g,
};

const FUNCTIONS = {
  js: [/\bfunction\b/g, /=>/g, /(?<![\w$.])(?<!function\s+)(?!(?:if|for|while|switch|catch|return|function|with|typeof|await|new)\b)[A-Za-z_$][\w$]*\s*\([^()]*\)\s*(?::\s*[^{=;]+)?\{/g],
  py: [/^[ \t]*(?:async[ \t]+)?def[ \t]+\w+/gm, /\blambda\b/g],
  rb: [/^[ \t]*def[ \t]+/gm],
  go: [/\bfunc\b/g],
  rs: [/\bfn\s+\w+/g],
  php: [/\bfunction\b/g],
  kt: [/\bfun\s+/g],
  swift: [/\bfunc\s+/g],
  scala: [/\bdef\s+/g],
  lua: [/\bfunction\b/g],
  sh: [/^[ \t]*(?:function[ \t]+[\w-]+|[\w-]+[ \t]*\(\))/gm],
  c: [/^[ \t]*(?!(?:return|if|else|for|while|switch|case|new|throw|delete|do)\b)(?:[\w<>\[\],*&:~?]+[ \t]+)+\**[\w:~]+[ \t]*\([^;{}]*\)[ \t]*(?:const[ \t]*)?(?:throws[ \t][\w., ]+)?(?:\{|$)/gm],
};

function stripStrings(line) {
  return line
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/`(?:\\.|[^`\\])*`/g, '``');
}

function countMatches(text, regexes) {
  let n = 0;
  for (const re of regexes) n += (text.match(re) || []).length;
  return n;
}

export function analyzeSource(text, lang = 'js') {
  const lines = text.split(/\r?\n/);
  const hashComments = HASH_COMMENT_LANGS.has(lang);
  let inBlock = false;      // /* ... */
  let inDoc = null;         // python """ or '''
  let inHtmlComment = false; // <!-- ... -->
  let commentLines = 0, codeLines = 0, longLines = 0, todos = 0;
  let tabIndent = false, spaceIndent = false;
  const code = [];
  const todoList = [];
  let longest = null;

  lines.forEach((raw, idx) => {
    if (raw.length > 120) {
      longLines++;
      if (!longest || raw.length > longest.length) longest = { line: idx + 1, length: raw.length };
    }
    const marks = raw.match(/\b(?:TODO|FIXME|HACK)\b/g);
    if (marks) {
      todos += marks.length;
      const m = /\b(?:TODO|FIXME|HACK)\b(?:\([^)]*\))?[:\s-]*(.*)$/.exec(raw);
      const text = (m ? m[1] : '').replace(/\*\/|-->|"""|'''/g, '').trim().slice(0, 60);
      if (todoList.length < 5) todoList.push({ line: idx + 1, text });
    }
    if (!/^\s*\*/.test(raw)) {           // skip the " * " lines of block comments
      if (/^\t+\S/.test(raw)) tabIndent = true;
      else if (/^ {2,}\S/.test(raw)) spaceIndent = true;
    }
    const t = raw.trim();
    if (!t) return;

    if (inDoc) { commentLines++; if (t.includes(inDoc)) inDoc = null; return; }
    if (inBlock) { commentLines++; if (t.includes('*/')) inBlock = false; return; }
    if (inHtmlComment) { commentLines++; if (t.includes('-->')) inHtmlComment = false; return; }
    if (lang === 'markup' && t.startsWith('<!--')) { commentLines++; if (!t.includes('-->')) inHtmlComment = true; return; }
    if (lang === 'asm' && t.startsWith(';')) { commentLines++; return; }

    if (lang === 'py' && /^[rubfRUBF]?("""|''')/.test(t)) {
      commentLines++;
      const q = t.match(/("""|''')/)[1];
      if (t.indexOf(q, t.indexOf(q) + 3) === -1) inDoc = q;
      return;
    }
    if (t.startsWith('//') || (hashComments && t.startsWith('#')) || (lang === 'lua' && t.startsWith('--'))) { commentLines++; return; }
    if (t.startsWith('/*') || (t.startsWith('*') && !hashComments)) {
      commentLines++;
      if (t.startsWith('/*') && !t.includes('*/')) inBlock = true;
      return;
    }

    codeLines++;
    let c = stripStrings(raw);
    c = c.replace(/\/\*.*?\*\//g, '');
    if (c.includes('/*')) { c = c.slice(0, c.indexOf('/*')); inBlock = true; }
    c = c.replace(/\/\/.*$/, '');
    if (hashComments) c = c.replace(/#.*$/, '');
    code.push(c);
  });

  const codeText = code.join('\n');
  const structured = !UNSTRUCTURED_LANGS.has(lang);
  const decisions = structured ? (codeText.match(DECISIONS[lang] || DECISIONS.default) || []).length : null;
  const functions = structured ? countMatches(codeText, FUNCTIONS[lang] || FUNCTIONS.c) : null;
  // gofmt indents with tabs and aligns with spaces, so Go is never "mixed"
  return { codeLines, commentLines, longLines, decisions, functions, todos, todoList, longest, mixedIndent: lang !== 'go' && tabIndent && spaceIndent };
}

// ---------- kinds of tests ----------

export function detectTestKinds(paths) {
  const kinds = { unit: false, integration: false, e2e: false };
  for (const p of paths) {
    if (/(^|\/)(e2e|cypress|playwright)(\/|[._-])|\.e2e\./i.test(p)) kinds.e2e = true;
    else if (/integration/i.test(p)) kinds.integration = true;
    else kinds.unit = true;
  }
  return kinds;
}

// ---------- versions (for the outdated-dependency check) ----------

function parseVer(spec) {
  if (typeof spec !== 'string') return null;
  const s = spec.trim();
  if (!s || /^(\*|x|latest|next)$/i.test(s) || /^(workspace:|github:|git|https?:|file:|link:|npm:|portal:)/i.test(s) || s.includes('/')) return null;
  const m = /(\d+)(?:\.(\d+))?/.exec(s);
  return m ? { major: Number(m[1]), minor: m[2] === undefined ? 0 : Number(m[2]) } : null;
}

export function declaredMajor(spec) {
  const v = parseVer(spec);
  return v ? v.major : null;
}

// True when the newest release is a major version past what the repo asks for.
// Below 1.0, a minor bump counts as a major one (semver treats it that way).
export function isMajorBehind(spec, latest) {
  const d = parseVer(spec), l = parseVer(latest);
  if (!d || !l) return false;
  if (l.major > d.major) return true;
  return d.major === 0 && l.major === 0 && l.minor > d.minor;
}

export function parseRequirement(line) {
  const t = line.trim();
  if (!t || t.startsWith('#') || t.startsWith('-')) return null;
  const m = /^([A-Za-z0-9._-]+)(?:\[[^\]]*\])?\s*((?:==|>=|<=|~=|!=|>|<)[^;#\s]*(?:\s*,\s*[^;#\s]+)*)/.exec(t);
  if (!m) return null;
  return { name: m[1], spec: m[2].startsWith('==') ? m[2].slice(2) : m[2] };
}

// ---------- duplication ----------

const DUP_WINDOW = 5;
// Lines that repeat across files without anyone copy-pasting logic: imports,
// lone brackets, comments (licence headers above all) and 'use strict'.
const NOISE_LINE = /^(import\b|from\b|#include\b|using\b|package\b|require\(|const \w+ = require\(|[{}()[\];,]+$|\/\/|\/\*|\*|#|"""|'''|['"]use strict['"];?$)/;

// Copy-pasted blocks of DUP_WINDOW or more lines, across or within files.
// files: [{ path, text }]. Returns the share of duplicated lines and the
// biggest blocks, with where each copy starts. Windows of lines are hashed to
// numbers, so a whole repo (millions of lines) fits in memory.
const fnv = (s) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
};
const djb = (s) => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0;
  return h;
};
const SPOT = 2 ** 21; // packs (file, index) into one number: file * SPOT + index

export function duplicateBlocks(files) {
  const norm = files.map((f) => {
    const hashA = [], hashB = [], line = [];
    f.text.split(/\r?\n/).forEach((l, i) => {
      const t = l.trim().replace(/\s+/g, ' ');
      if (t.length <= 2 || NOISE_LINE.test(t)) return;
      hashA.push(fnv(t)); hashB.push(djb(t)); line.push(i + 1);
    });
    return { hashA, hashB, line };
  });
  const total = norm.reduce((s, f) => s + f.line.length, 0);
  if (!total) return { percent: 0, blocks: [] };
  const seen = new Map(); // window hash -> packed spot, or an array of them once repeated
  norm.forEach((f, fi) => {
    for (let i = 0; i + DUP_WINDOW <= f.line.length; i++) {
      let a = 0, b = 0;
      for (let k = 0; k < DUP_WINDOW; k++) {
        a = (Math.imul(a, 0x01000193) ^ f.hashA[i + k]) >>> 0;
        b = (Math.imul(b, 31) + f.hashB[i + k]) >>> 0;
      }
      const key = a * 2097152 + (b & 0x1fffff);
      const spot = fi * SPOT + i;
      const prev = seen.get(key);
      if (prev === undefined) seen.set(key, spot);
      else if (typeof prev === 'number') seen.set(key, [prev, spot]);
      else if (prev.length < 50) prev.push(spot);
    }
  });
  // A file kept in two versions (v1/engine.js and v2/engine.js, or Apollo's two
  // programs each with its own INTERPRETER.agc) shares code by design; only
  // repeats inside one file, or across differently named files, are copy-paste.
  const twinName = files.map((f) => f.path.split('/').pop().replace(/\.[^.]+$/, '').replace(/[^a-z0-9]/gi, '').toLowerCase());
  const copies = (s, t) => {
    const fs = Math.floor(s / SPOT), ft = Math.floor(t / SPOT);
    return fs === ft || twinName[fs] !== twinName[ft];
  };
  const dup = norm.map((f) => new Uint8Array(f.line.length));
  const pairs = [];
  for (const spots of seen.values()) {
    if (typeof spots === 'number') continue;
    let first = null, added = 0;
    for (const s of spots) {
      if (!spots.some((t) => t !== s && copies(s, t))) continue;
      const fi = Math.floor(s / SPOT), start = s % SPOT;
      for (let k = 0; k < DUP_WINDOW; k++) dup[fi][start + k] = 1;
      if (first === null) first = s;
      else if (added < 3 && copies(first, s)) {
        pairs.push([Math.floor(first / SPOT), first % SPOT, Math.floor(s / SPOT), s % SPOT]);
        added++;
      }
    }
  }
  // The overlapping windows of one long block merge into one block.
  pairs.sort((x, y) => x[0] - y[0] || x[2] - y[2] || x[1] - y[1] || x[3] - y[3]);
  const runs = [];
  for (const [fa, ia, fb, ib] of pairs) {
    const prev = runs.at(-1);
    if (prev && prev.fa === fa && prev.fb === fb && prev.ia + prev.run === ia && prev.ib + prev.run === ib) prev.run++;
    else runs.push({ fa, ia, fb, ib, run: 1 });
  }
  let dupLines = 0;
  for (const arr of dup) for (let i = 0; i < arr.length; i++) dupLines += arr[i];
  return {
    percent: Math.round((dupLines / total) * 1000) / 10,
    blocks: runs
      .map((r) => ({
        a: { path: files[r.fa].path, line: norm[r.fa].line[r.ia] },
        b: { path: files[r.fb].path, line: norm[r.fb].line[r.ib] },
        lines: DUP_WINDOW + r.run - 1,
      }))
      .sort((x, y) => y.lines - x.lines)
      .slice(0, 5),
  };
}


export function duplicationPercent(texts) {
  return duplicateBlocks(texts.map((text, i) => ({ path: String(i), text }))).percent;
}

// ---------- which extra files the secret scan reads ----------

const BINARY_EXT = /\.(png|jpe?g|gif|ico|svg|webp|bmp|tiff?|psd|woff2?|ttf|otf|eot|zip|gz|tgz|bz2|xz|7z|rar|pdf|mp[34]|mov|avi|webm|wav|ogg|flac|exe|dll|so|dylib|jar|class|pyc|o|a|bin|wasm|lockb|sqlite|db)$/i;
const SUSPICIOUS_NAME = /(key|secret|cred|token|passw|auth|\.env|\.pem|config|settings|\.npmrc|\.pypirc|\.netrc|id_rsa|\.p12)/i;
// Places that show sample keys on purpose: documentation, examples, test fixtures.
const SHOWCASE = /(^|\/)(docs?|documentation|examples?|samples?|demos?|tests?|__tests__|spec|fixtures?|testdata)\/|\.(md|mdx|rst|adoc)$/i;

// Beyond the sampled code, secrets hide in small text files of every kind: an
// extensionless "keys", a .env, a settings.yml. Scan up to `max` of them,
// suspicious names first, skipping binaries, vendored folders and big files.
export function secretScanTargets(blobs, alreadyRead, max = 40) {
  return blobs
    .filter((b) => b.type === 'blob' && b.size > 0 && b.size <= 100_000 && !alreadyRead.has(b.path))
    .filter((b) => !BINARY_EXT.test(b.path) && !SHOWCASE.test(b.path) && classifyPath(b.path) !== 'ignored' && !LOCKFILES.includes(b.path.split('/').pop()))
    .sort((x, y) => Number(SUSPICIOUS_NAME.test(y.path.split('/').pop())) - Number(SUSPICIOUS_NAME.test(x.path.split('/').pop())) || x.size - y.size)
    .slice(0, max);
}

// ---------- source files with no test ----------

const NOT_WORTH_A_TEST = new Set(['index', 'main', '__init__', '__main__', 'mod', 'lib', 'setup', 'conftest', 'types', 'constants', 'config', 'version', 'globals']);
const stemOf = (path) => path.split('/').pop().replace(/\.[^.]+$/, '');

// Source files (largest first) whose name never appears in any test file's name.
// Only for repos that name tests after files: if fewer than 30% of files match a
// test, the repo names tests some other way (by feature, say) and we say nothing.
export function untestedFiles(sources, testPaths, n = 3) {
  const tested = new Set(testPaths.map((p) => stemOf(p)
    .replace(/^test_/i, '').replace(/_test$/i, '').replace(/[._-](test|spec|e2e)$/i, '').replace(/Tests?$/, '')
    .toLowerCase()));
  const testStems = [...tested];
  // A test named after the file, or containing its name (test_appctx covers ctx),
  // counts: better to miss an untested file than to accuse a tested one.
  const hasTest = (stem) => tested.has(stem) || (stem.length >= 3 && testStems.some((t) => t.includes(stem)));
  const eligible = sources.filter((s) => s.size >= 1000 && !NOT_WORTH_A_TEST.has(stemOf(s.path).toLowerCase())
    && !/(^|\/)(examples?|samples?|demos?|docs?|benchmarks?|bench|scripts?|tools?)\//i.test(s.path));
  const untested = eligible.filter((s) => !hasTest(stemOf(s.path).toLowerCase()));
  if (!eligible.length || (eligible.length - untested.length) / eligible.length < 0.3) return [];
  return untested
    .sort((a, b) => b.size - a.size)
    .slice(0, n)
    .map((s) => s.path);
}

// ---------- secrets (gitleaks-lite) ----------

const SECRET_RULES = [
  { kind: 'Private key', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/ },
  { kind: 'AWS access key', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { kind: 'GitHub token', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{60,}\b/ },
  { kind: 'Slack token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { kind: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { kind: 'Stripe live key', re: /\b(?:sk|rk)_live_[0-9a-zA-Z]{20,}\b/ },
  { kind: 'Hard-coded credential', re: /(?:api[_-]?key|secret[_-]?key|client[_-]?secret|password|passwd|access[_-]?token|auth[_-]?token)["']?\s*[:=]\s*["']([^"'\s]{16,})["']/i, group: 1 },
];
const PLACEHOLDER = /example|your|xxx|changeme|placeholder|dummy|sample|fake|redacted|<|\$\{|\{\{|process\.env|os\.environ|getenv|\*\*\*/i;

function mask(value) {
  if (value.startsWith('-----')) return 'BEGIN … PRIVATE KEY';
  return `${value.slice(0, 4)}… (${value.length} chars)`;
}

export function findSecrets(text, file) {
  const hits = [];
  text.split(/\r?\n/).forEach((line, i) => {
    for (const rule of SECRET_RULES) {
      const m = rule.re.exec(line);
      if (!m) continue;
      const value = rule.group ? m[rule.group] : m[0];
      if (PLACEHOLDER.test(value) || (rule.group && PLACEHOLDER.test(line))) continue;
      hits.push({ kind: rule.kind, file, line: i + 1, preview: mask(value) });
      break; // one finding per line
    }
  });
  return hits;
}

// ---------- dependencies ----------

export const MANIFESTS = ['package.json', 'pyproject.toml', 'requirements.txt', 'go.mod', 'Cargo.toml', 'Gemfile', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'composer.json', 'Pipfile'];
export const LOCKFILES = ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb', 'bun.lock', 'poetry.lock', 'Pipfile.lock', 'uv.lock', 'Cargo.lock', 'go.sum', 'Gemfile.lock', 'composer.lock', 'gradle.lockfile', 'pdm.lock'];

function tomlSectionKeys(text, sectionTest) {
  let inSection = false, n = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const sec = /^\[([^\]]+)\]$/.exec(line);
    if (sec) { inSection = sectionTest(sec[1]); continue; }
    if (inSection && /^[A-Za-z0-9_.-]+\s*=/.test(line) && !/^python\s*=/.test(line)) n++;
  }
  return n;
}

export function countDependencies(name, text) {
  try {
    switch (name) {
      case 'package.json': {
        const j = JSON.parse(text);
        return ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
          .reduce((s, k) => s + Object.keys(j[k] || {}).length, 0);
      }
      case 'composer.json': {
        const j = JSON.parse(text);
        return [...Object.keys(j.require || {}), ...Object.keys(j['require-dev'] || {})].filter((k) => k !== 'php' && !k.startsWith('ext-')).length;
      }
      case 'requirements.txt':
        return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && !l.startsWith('-')).length;
      case 'go.mod': {
        let n = 0, inBlock = false;
        for (const raw of text.split(/\r?\n/)) {
          const l = raw.trim();
          if (/^require\s*\($/.test(l)) { inBlock = true; continue; }
          if (inBlock && l === ')') { inBlock = false; continue; }
          if (inBlock && l && !l.startsWith('//')) n++;
          else if (/^require\s+\S+\s+\S+/.test(l)) n++;
        }
        return n;
      }
      case 'Cargo.toml':
        return tomlSectionKeys(text, (s) => /(^|\.)(dev-|build-)?dependencies$/.test(s));
      case 'Pipfile':
        return tomlSectionKeys(text, (s) => s === 'packages' || s === 'dev-packages');
      case 'pyproject.toml': {
        const poetry = tomlSectionKeys(text, (s) => /^tool\.poetry\.(dev-)?(group\.\w+\.)?dependencies$/.test(s));
        const arr = /^\s*dependencies\s*=\s*\[([\s\S]*?)\]/m.exec(text);
        const pep = arr ? (arr[1].match(/["'][^"']+["']/g) || []).length : 0;
        return poetry + pep;
      }
      case 'Gemfile':
        return (text.match(/^\s*gem\s+['"]/gm) || []).length;
      case 'pom.xml':
        return (text.match(/<dependency>/g) || []).length;
      case 'build.gradle':
      case 'build.gradle.kts':
        return (text.match(/^\s*(implementation|api|compileOnly|runtimeOnly|testImplementation|kapt|ksp)\s*[ (]/gm) || []).length;
      default:
        return null;
    }
  } catch {
    return null;
  }
}

// ---------- README ----------

export function analyzeReadme(text) {
  if (!text) return { words: 0, hasSetup: false, hasCodeBlock: false };
  const prose = text.replace(/```[\s\S]*?```/g, ' ').replace(/<[^>]+>/g, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ');
  const words = (prose.match(/[A-Za-z][\w'-]*/g) || []).length;
  return {
    words,
    hasSetup: /^#{1,4}.*\b(install|installation|getting started|setup|set up|usage|quick ?start|how to (use|run))\b/im.test(text)
      || /\b(pip3?|npm|yarn|pnpm|bun|cargo|gem|composer|brew|go)\s+(install|add|get|i)\b/i.test(text),
    hasCodeBlock: /```|^ {4}\S/m.test(text),
  };
}
