// The full scan reads a repo's whole codebase from one GitHub tarball.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { Readable } from 'node:stream';
import { TarParser, readTarball } from '../server/fullscan.js';
import { duplicateBlocks } from '../server/metrics.js';

// A minimal tar writer, so the tests build real archives byte by byte.
function header(name, size, type = '0', prefix = '') {
  const h = Buffer.alloc(512, 0);
  h.write(name, 0, 100, 'utf8');
  h.write('0000644\0', 100);
  h.write('0000000\0', 108);
  h.write('0000000\0', 116);
  h.write(size.toString(8).padStart(11, '0') + '\0', 124);
  h.write('00000000000\0', 136);
  h.write('        ', 148); // checksum placeholder
  h.write(type, 156);
  h.write('ustar\0', 257);
  h.write('00', 263);
  if (prefix) h.write(prefix, 345, 155, 'utf8');
  let sum = 0;
  for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
  return h;
}
const pad = (buf) => Buffer.concat([buf, Buffer.alloc((512 - (buf.length % 512)) % 512, 0)]);
function tar(entries) {
  const parts = [];
  for (const e of entries) {
    const data = Buffer.from(e.data ?? '', 'utf8');
    if (e.pax) {
      const rec = (k, v) => { const body = ` ${k}=${v}\n`; let len = body.length; len += String(len + String(len).length).length; return `${len}${body}`; };
      const pax = Buffer.from(rec('path', e.pax), 'utf8');
      parts.push(header('PaxHeader', pax.length, 'x'), pad(pax));
    }
    parts.push(header(e.name, data.length, e.type || '0', e.prefix), pad(data));
  }
  parts.push(Buffer.alloc(1024, 0));
  return Buffer.concat(parts);
}

test('TarParser reads files, skips folders, and honours pax long names and ustar prefixes', () => {
  const longName = `repo-abc123/${'deep/'.repeat(30)}file.js`;
  const archive = tar([
    { name: 'pax_global_header', type: 'g', data: '52 comment=abc123\n' },
    { name: 'repo-abc123/', type: '5' },
    { name: 'repo-abc123/src/app.js', data: 'const a = 1;\n' },
    { name: 'x', pax: longName, data: 'let deep = true;\n' },
    { name: 'util.py', prefix: 'repo-abc123/lib', data: 'def f():\n    return 1\n' },
  ]);
  const seen = [];
  const p = new TarParser((path, size, take) => { seen.push(path); return true; }, (path, buf) => seen.push(`${path}=${buf.toString()}`));
  // Feed in awkward chunk sizes to prove the parser copes with split headers.
  for (let i = 0; i < archive.length; i += 333) p.push(archive.subarray(i, i + 333));
  assert.ok(seen.includes('src/app.js=const a = 1;\n'), seen.join(' | '));
  assert.ok(seen.includes(`${'deep/'.repeat(30)}file.js=let deep = true;\n`));
  assert.ok(seen.includes('lib/util.py=def f():\n    return 1\n'));
  assert.ok(!seen.some((s) => s.startsWith('repo-abc123')), 'the top folder is stripped');
});

test('readTarball keeps the files asked for, within the byte budget', async () => {
  const archive = gzipSync(tar([
    { name: 'r-1/a.js', data: 'x'.repeat(100) },
    { name: 'r-1/b.png', data: 'binary' },
    { name: 'r-1/c.js', data: 'y'.repeat(100) },
  ]));
  const out = await readTarball(Readable.from([archive]), { want: (p) => p.endsWith('.js'), maxBytes: 150 });
  assert.deepEqual(out.files.map((f) => f.path), ['a.js']);
  assert.equal(out.complete, false, 'stopped early because of the budget');
  const all = await readTarball(Readable.from([archive]), { want: (p) => p.endsWith('.js'), maxBytes: 10_000 });
  assert.deepEqual(all.files.map((f) => f.path), ['a.js', 'c.js']);
  assert.equal(all.complete, true);
});

test('a file kept in two versions (same name, different folders) is not copy-paste', () => {
  const block = ['alpha(); beta();', 'gamma(); delta();', 'epsilon(); zeta();', 'eta(); theta();', 'iota(); kappa();'].join('\n');
  const parallel = duplicateBlocks([
    { path: 'Comanche055/INTERPRETER.agc', text: block },
    { path: 'Luminary099/INTERPRETER.agc', text: block },
    { path: 'Comanche055/AGC_BLOCK_TWO_SELF-CHECK.agc', text: `x();\n${block}` },
    { path: 'Luminary099/AGC_BLOCK_TWO_SELF_CHECK.agc', text: `y();\n${block}` },
  ]);
  // Every copy of the block has a twin of the same name, but INTERPRETER and
  // SELF_CHECK are different files, so the copies across them still count.
  assert.ok(parallel.blocks.every((b) => b.a.path.split('/').pop().replace(/[^a-z0-9]/gi, '').toLowerCase()
    !== b.b.path.split('/').pop().replace(/[^a-z0-9]/gi, '').toLowerCase()), JSON.stringify(parallel.blocks));
  const onlyTwins = duplicateBlocks([
    { path: 'v1/engine.js', text: block },
    { path: 'v2/engine.js', text: block },
  ]);
  assert.equal(onlyTwins.blocks.length, 0);
  assert.equal(onlyTwins.percent, 0);
});

test('duplicate detection scales: 2,000 files and 200,000 lines in a few seconds', () => {
  const files = [];
  for (let f = 0; f < 2000; f++) {
    const lines = [];
    for (let i = 0; i < 100; i++) lines.push(`const v${f}_${i} = compute(${f}, ${i}); // unique`);
    files.push({ path: `src/f${f}.js`, text: lines.join('\n') });
  }
  files[7].text += '\nshared_one(); shared_a();\nshared_two(); shared_b();\nshared_three();\nshared_four();\nshared_five();';
  files[1500].text += '\nshared_one(); shared_a();\nshared_two(); shared_b();\nshared_three();\nshared_four();\nshared_five();';
  const t = Date.now();
  const r = duplicateBlocks(files);
  assert.ok(Date.now() - t < 8000, `took ${Date.now() - t} ms`);
  assert.equal(r.blocks.length, 1);
  assert.deepEqual([r.blocks[0].a.path, r.blocks[0].b.path], ['src/f7.js', 'src/f1500.js']);
});
