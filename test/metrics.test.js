import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRepo, analyzeSource, findSecrets, duplicationPercent, classifyPath, countDependencies } from '../server/metrics.js';

test('parseRepo accepts owner/repo, URLs, .git and trailing slashes', () => {
  assert.deepEqual(parseRepo('facebook/react'), { owner: 'facebook', repo: 'react' });
  assert.deepEqual(parseRepo('https://github.com/facebook/react'), { owner: 'facebook', repo: 'react' });
  assert.deepEqual(parseRepo('https://github.com/facebook/react.git'), { owner: 'facebook', repo: 'react' });
  assert.deepEqual(parseRepo('github.com/facebook/react/tree/main/packages'), { owner: 'facebook', repo: 'react' });
  assert.deepEqual(parseRepo('  vercel/next.js/  '), { owner: 'vercel', repo: 'next.js' });
  assert.equal(parseRepo('not a repo'), null);
  assert.equal(parseRepo(''), null);
  assert.equal(parseRepo('https://gitlab.com/a/b'), null);
});

test('analyzeSource counts functions, decisions and comments in JS', () => {
  const src = [
    '// adds things',
    'function add(a, b) {',
    '  if (a && b) return a + b;',
    '  return 0;',
    '}',
    'const twice = (x) => x * 2;',
    '',
    '/* block',
    ' * comment */',
    'class A { run(x) { for (const y of x) { if (y) { console.log(y) } } } }',
  ].join('\n');
  const r = analyzeSource(src, 'js');
  assert.equal(r.functions, 3);           // add, twice, run
  assert.equal(r.decisions, 4);           // if, &&, for, if
  assert.equal(r.commentLines, 3);
  assert.equal(r.codeLines, 6);
  assert.equal(r.longLines, 0);
});

test('analyzeSource understands Python def and boolean keywords', () => {
  const src = [
    '"""Module docstring."""',
    'def f(x):',
    '    # note',
    '    if x and x > 2 or x < -1:',
    '        return 1',
    '    elif x:',
    '        return 2',
    '    return 3',
    '',
    'async def g():',
    '    for i in range(3):',
    '        pass',
  ].join('\n');
  const r = analyzeSource(src, 'py');
  assert.equal(r.functions, 2);
  assert.equal(r.decisions, 5);           // if, and, or, elif, for
  assert.equal(r.commentLines, 2);
});

test('analyzeSource ignores keywords inside strings', () => {
  const r = analyzeSource('const s = "if for while && ||";\n', 'js');
  assert.equal(r.decisions, 0);
});

test('findSecrets flags real-looking keys, masks them, and skips placeholders', () => {
  const text = [
    'const aws = "AKIAABCDEFGHIJKLMNOP";',
    'token = "ghp_abcdefghijklmnopqrstuvwxyz0123456789"',
    'api_key = "your_api_key_here_xxxxxxxx"',
    'const key = process.env.API_KEY;',
    '-----BEGIN RSA PRIVATE KEY-----',
  ].join('\n');
  const hits = findSecrets(text, 'src/config.js');
  const kinds = hits.map((h) => h.kind).sort();
  assert.deepEqual(kinds, ['AWS access key', 'GitHub token', 'Private key']);
  for (const h of hits) {
    assert.ok(!h.preview.includes('ABCDEFGHIJKLMNOP'), 'preview must be masked');
    assert.equal(h.file, 'src/config.js');
  }
});

test('duplicationPercent finds copy-pasted blocks across files', () => {
  const block = ['let total = 0;', 'for (const item of items) {', '  total += item.price * item.qty;', '  log(item.name);', '}', 'return total;'];
  const a = ['function a(items) {', ...block, '}'].join('\n');
  const b = ['function b(items) {', ...block, '}'].join('\n');
  const c = ['function c() {', '  return 42;', '}'].join('\n');
  const dup = duplicationPercent([a, b, c]);
  assert.ok(dup > 30 && dup < 80, `expected a large share duplicated, got ${dup}`);
  assert.equal(duplicationPercent([c]), 0);
});

test('classifyPath separates source, tests and vendored code', () => {
  assert.equal(classifyPath('src/app.ts'), 'source');
  assert.equal(classifyPath('src/app.test.ts'), 'test');
  assert.equal(classifyPath('tests/test_app.py'), 'test');
  assert.equal(classifyPath('__tests__/x.js'), 'test');
  assert.equal(classifyPath('pkg/server_test.go'), 'test');
  assert.equal(classifyPath('node_modules/x/index.js'), 'ignored');
  assert.equal(classifyPath('dist/bundle.min.js'), 'ignored');
  assert.equal(classifyPath('README.md'), 'other');
});

test('countDependencies reads common manifests', () => {
  assert.equal(countDependencies('package.json', JSON.stringify({ dependencies: { a: '1', b: '2' }, devDependencies: { c: '3' } })), 3);
  assert.equal(countDependencies('requirements.txt', 'flask==2\n# comment\n\nrequests>=2\n-r other.txt\n'), 2);
  assert.equal(countDependencies('go.mod', 'module x\n\nrequire (\n\tgithub.com/a/b v1\n\tgithub.com/c/d v2\n)\nrequire github.com/e/f v3\n'), 3);
  assert.equal(countDependencies('Cargo.toml', '[package]\nname="x"\n[dependencies]\nserde = "1"\ntokio = { version = "1" }\n[dev-dependencies]\nfoo = "1"\n'), 3);
});
