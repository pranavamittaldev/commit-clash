// Reads a repo's whole codebase from the one tarball GitHub serves for a
// commit, instead of sampling files one download at a time. Streams the
// archive through gunzip and a small tar parser, keeping only the files the
// caller wants, inside a byte budget and a deadline, so a giant repo degrades
// to "read as much as fits" instead of hanging.
import { createGunzip } from 'node:zlib';
import { Readable } from 'node:stream';

const readStr = (buf, start, len) => {
  const slice = buf.subarray(start, start + len);
  const end = slice.indexOf(0);
  return slice.subarray(0, end === -1 ? slice.length : end).toString('utf8');
};

function parseSize(field) {
  if (field[0] & 0x80) { // base-256, for files over 8 GB
    let n = 0;
    for (let i = 1; i < field.length; i++) n = n * 256 + field[i];
    return n;
  }
  return parseInt(readStr(field, 0, field.length).trim() || '0', 8) || 0;
}

function paxPath(buf) {
  const text = buf.toString('utf8');
  let i = 0;
  while (i < text.length) {
    const sp = text.indexOf(' ', i);
    if (sp === -1) break;
    const len = parseInt(text.slice(i, sp), 10);
    if (!len) break;
    const rec = text.slice(sp + 1, i + len - 1);
    const eq = rec.indexOf('=');
    if (rec.slice(0, eq) === 'path') return rec.slice(eq + 1);
    i += len;
  }
  return null;
}

// Push decompressed bytes in any chunk sizes. `want(path, size)` decides
// whether a file's bytes are kept; `onFile(path, buffer)` receives them.
// Paths have the archive's top folder ("owner-repo-sha/") stripped.
export class TarParser {
  constructor(want, onFile) {
    this.want = want;
    this.onFile = onFile;
    this.buf = Buffer.alloc(0);
    this.state = 'header';
    this.remaining = 0;
    this.pad = 0;
    this.cur = null;
    this.chunks = [];
    this.nextPath = null;
  }

  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    let off = 0;
    for (;;) {
      if (this.state === 'header') {
        if (this.buf.length - off < 512) break;
        const h = this.buf.subarray(off, off + 512);
        off += 512;
        if (h[0] === 0 && h.every((b) => b === 0)) continue; // end-of-archive blocks
        const type = h[156] === 0 ? '0' : String.fromCharCode(h[156]);
        const size = parseSize(h.subarray(124, 136));
        const name = readStr(h, 0, 100);
        const prefix = readStr(h, 345, 155);
        const path = this.nextPath ?? (prefix ? `${prefix}/${name}` : name);
        this.remaining = size;
        this.pad = (512 - (size % 512)) % 512;
        this.chunks = [];
        if (type === 'x' || type === 'L') {
          this.cur = { kind: type, keep: true };
        } else if (type === '0' || type === '7') {
          this.nextPath = null;
          const rel = path.replace(/^[^/]*\//, '');
          this.cur = { kind: 'file', path: rel, keep: Boolean(rel) && this.want(rel, size) };
        } else {
          if (type !== 'g') this.nextPath = null;
          this.cur = { kind: 'skip', keep: false };
        }
        this.state = 'data';
      } else {
        if (this.remaining > 0) {
          const n = Math.min(this.buf.length - off, this.remaining);
          if (n <= 0) break;
          if (this.cur.keep) this.chunks.push(Buffer.from(this.buf.subarray(off, off + n)));
          off += n;
          this.remaining -= n;
          if (this.remaining > 0) break;
        }
        const p = Math.min(this.buf.length - off, this.pad);
        off += p;
        this.pad -= p;
        if (this.pad > 0) break;
        this.finishEntry();
        this.state = 'header';
      }
    }
    this.buf = this.buf.subarray(off);
  }

  finishEntry() {
    const { cur } = this;
    if (cur.kind === 'x') this.nextPath = paxPath(Buffer.concat(this.chunks));
    else if (cur.kind === 'L') this.nextPath = readStr(Buffer.concat(this.chunks), 0, Infinity);
    else if (cur.kind === 'file' && cur.keep) this.onFile(cur.path, Buffer.concat(this.chunks));
    this.chunks = [];
  }
}

/**
 * Stream a gzipped tarball and keep the wanted files.
 * @returns {{ files: {path:string,text:string}[], complete: boolean, bytes: number }}
 * complete is false when the byte budget, file cap or deadline cut it short.
 */
export async function readTarball(stream, { want, maxBytes = 80e6, maxFiles = 8000, deadline = Infinity } = {}) {
  const files = [];
  let kept = 0, stop = false, complete = true;
  const parser = new TarParser(
    (path, size) => {
      if (stop || !want(path, size)) return false;
      if (kept + size > maxBytes || files.length >= maxFiles) { stop = true; complete = false; return false; }
      kept += size;
      return true;
    },
    (path, buf) => files.push({ path, text: buf.toString('utf8') }),
  );
  const gunzip = stream.pipe(createGunzip());
  try {
    for await (const chunk of gunzip) {
      parser.push(chunk);
      if (Date.now() > deadline) { stop = true; complete = false; }
      if (stop) break;
    }
  } finally {
    gunzip.destroy();
    stream.destroy?.();
  }
  return { files, complete, bytes: kept };
}

// Download github.com/<full> at <ref> as one tarball and read it.
export async function downloadAndRead(full, ref, token, opts = {}) {
  const headers = { 'User-Agent': 'commit-clash', Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const timeoutMs = opts.timeoutMs ?? 90_000;
  const res = await fetch(`https://api.github.com/repos/${full}/tarball/${encodeURIComponent(ref)}`, {
    headers, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs + 5_000),
  });
  if (!res.ok || !res.body) throw new Error(`tarball download failed (${res.status})`);
  return readTarball(Readable.fromWeb(res.body), { ...opts, deadline: Date.now() + timeoutMs });
}
