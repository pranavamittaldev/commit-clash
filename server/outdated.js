// How far behind are a repo's dependencies? Looks up the newest release of up to
// 40 declared packages on npm or PyPI and counts the ones a major version behind.
import { declaredMajor, isMajorBehind, parseRequirement } from './metrics.js';
import { mapLimit } from './github.js';

const MAX_CHECKED = 40;

async function getJSON(url) {
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'commit-clash' }, signal: AbortSignal.timeout(8000) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

function declared(manifest, text) {
  if (manifest === 'package.json') {
    try {
      const j = JSON.parse(text);
      return [...Object.entries(j.dependencies || {}), ...Object.entries(j.devDependencies || {})]
        .map(([name, spec]) => ({ name, spec, eco: 'npm' }));
    } catch {
      return [];
    }
  }
  if (manifest === 'requirements.txt') {
    return text.split(/\r?\n/).map(parseRequirement).filter(Boolean).map((r) => ({ ...r, eco: 'pypi' }));
  }
  if (manifest === 'pyproject.toml') {
    // PEP 621: dependencies = ["flask>=3", ...]
    const arr = /^\s*dependencies\s*=\s*\[([\s\S]*?)\]/m.exec(text);
    const lines = arr ? (arr[1].match(/["']([^"']+)["']/g) || []).map((s) => s.slice(1, -1)) : [];
    return lines.map(parseRequirement).filter(Boolean).map((r) => ({ ...r, eco: 'pypi' }));
  }
  return null;
}

async function latestVersion({ name, eco }) {
  if (eco === 'npm') {
    const path = encodeURIComponent(name).replace(/^%40/, '@');
    return (await getJSON(`https://registry.npmjs.org/${path}/latest`))?.version ?? null;
  }
  return (await getJSON(`https://pypi.org/pypi/${encodeURIComponent(name)}/json`))?.info?.version ?? null;
}

export async function checkOutdated(manifest, text) {
  const deps = declared(manifest, text);
  if (!deps) return null; // ecosystem not supported yet
  const pinned = deps.filter((d) => declaredMajor(d.spec) !== null).slice(0, MAX_CHECKED);
  const results = await mapLimit(pinned, 8, async (d) => {
    const latest = await latestVersion(d);
    return latest ? { name: d.name, spec: d.spec, latest, behind: isMajorBehind(d.spec, latest) } : null;
  });
  const checked = results.filter(Boolean);
  const behind = checked.filter((r) => r.behind);
  return {
    checked: checked.length,
    behind: behind.length,
    names: behind.map((r) => r.name),
    details: behind.map(({ name, spec, latest }) => ({ name, spec, latest })),
  };
}
