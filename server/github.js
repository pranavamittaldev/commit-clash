// Thin GitHub client. Uses GITHUB_TOKEN, else the `gh` CLI's login, else goes
// anonymous (60 requests an hour, enough for a few comparisons).
import { execFileSync } from 'node:child_process';

const API = 'https://api.github.com';
let token;

export function getToken() {
  if (token !== undefined) return token;
  token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || null;
  if (!token) {
    try {
      token = execFileSync('gh', ['auth', 'token'], { timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || null;
    } catch {
      token = null;
    }
  }
  return token;
}

export class GitHubError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function headers(accept = 'application/vnd.github+json') {
  const h = { Accept: accept, 'User-Agent': 'commit-clash', 'X-GitHub-Api-Version': '2022-11-28' };
  const t = getToken();
  if (t) h.Authorization = `Bearer ${t}`;
  return h;
}

async function request(url, accept) {
  let res;
  try {
    res = await fetch(url, { headers: headers(accept), signal: AbortSignal.timeout(20000) });
  } catch (err) {
    throw new GitHubError(`Could not reach GitHub (${err.name === 'TimeoutError' ? 'timed out' : err.message})`, 502);
  }
  if (res.ok) return res;
  if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0') {
    const reset = new Date(Number(res.headers.get('x-ratelimit-reset')) * 1000);
    const hint = getToken() ? '' : ' Log in with `gh auth login` or set GITHUB_TOKEN for 5,000 requests an hour.';
    throw new GitHubError(`GitHub rate limit reached; it resets at ${reset.toLocaleTimeString()}.${hint}`, 429);
  }
  throw new GitHubError(`GitHub said ${res.status} for ${url.replace(API, '')}`, res.status);
}

export async function api(path, { accept, allow404 = false } = {}) {
  try {
    const res = await request(API + path, accept);
    if (res.status === 204) return null;
    return accept && accept.includes('raw') ? res.text() : res.json();
  } catch (err) {
    if (allow404 && (err.status === 404 || err.status === 409)) return null;
    throw err;
  }
}

export async function raw(fullName, ref, path) {
  const enc = path.split('/').map(encodeURIComponent).join('/');
  const url = `https://raw.githubusercontent.com/${fullName}/${encodeURIComponent(ref)}/${enc}`;
  try {
    const res = await request(url);
    return await res.text();
  } catch {
    return null; // one unreadable file never sinks the analysis
  }
}

export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}
