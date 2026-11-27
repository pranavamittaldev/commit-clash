// The post-match autopsy: why the loser lost, in developer terms. Every point
// of damage it took is traced to the weak spot that let it through, broken
// armour is listed with the file behind it, and each weak spot that landed
// comes with the fix that would have blocked it.

// How to fix each kind of weak spot (tags from server/findings.js).
export const FIX_ADVICE = {
  secret: (f) => `Revoke the key, delete it from ${f.file}, and load it from an environment variable`,
  sensitive: (f) => `Remove ${f.file} from the repo and its history, then add it to .gitignore`,
  nolock: () => 'Commit the lockfile so every install gets the same versions',
  nodependabot: () => 'Add .github/dependabot.yml so outdated and vulnerable packages get pull requests',
  todo: () => 'Finish it, or turn it into an issue so it stops hiding in the code',
  dup: (f) => `Move the shared lines into one function or module that ${f.file.split('/').pop()} and ${String(f.other || '').split('/').pop() || 'the copy'} both import`,
  branchy: () => 'Split the long conditionals into small, named functions',
  longline: () => 'Break the line up, or let a formatter wrap it',
  mixed: () => 'Pick tabs or spaces and run a formatter over the file',
  notests: () => 'Add a test runner and a first test for the main path',
  untested: (f) => `Add a test file for ${f.file.split('/').pop()}`,
  cifail: () => 'Fix the failing workflow so the main branch goes green again',
  noci: () => 'Add a GitHub Actions workflow that runs the tests on every push',
  giant: (f) => `Split ${f.file.split('/').pop()} into smaller modules, one job each`,
  crowd: () => 'Group the files into folders by feature',
  rootloose: () => 'Move the source files out of the root into src/',
  silent: (f) => `Explain the tricky parts of ${f.file.split('/').pop()} in comments`,
  noreadme: () => 'Write a README that says what it is and how to run it',
  shortreadme: () => 'Grow the README: what it does, how to install it, how to use it',
  nosetup: () => 'Add install and usage steps to the README',
  nolicense: () => 'Add a LICENSE file (MIT is the usual choice)',
  stale: () => 'Push something: even a dependency bump shows the project is alive',
  idle: () => 'Commit again; three idle months reads as abandoned',
  bus: () => 'Invite a second maintainer so the project survives one person leaving',
  issues: () => 'Triage the open issues: close the stale ones, label the rest',
  outdated: (f) => (f.name && f.latest ? `Upgrade ${f.name} to ${f.latest}` : 'Upgrade the outdated packages'),
};

const OTHER = { param: 'other', label: 'Clean hits on no particular weakness' };

/**
 * @param sim    simulate() result or a finished duel (events, winner, method)
 * @param lines  describe() output for each event, in order ({ text, weak })
 * @param ctx    { names, parts }
 */
export function buildAutopsy(sim, lines, ctx) {
  if (!sim.winner || sim.winner === 'draw') return { loser: null, winner: null, method: sim.method, damage: [], broken: [], fixes: [] };
  const winner = sim.winner;
  const loser = winner === 'a' ? 'b' : 'a';
  const byParam = new Map();
  const fixes = new Map();
  sim.events.forEach((e, i) => {
    if (e.target !== loser || !e.damage) return;
    const weak = lines[i]?.weak;
    const key = weak ? weak.param : OTHER.param;
    const row = byParam.get(key) || { param: key, label: weak ? weak.label : OTHER.label, hp: 0, hits: 0 };
    row.hp += e.damage;
    row.hits++;
    byParam.set(key, row);
    if (weak && !fixes.has(weak.text)) {
      const advise = FIX_ADVICE[weak.tag];
      fixes.set(weak.text, {
        tag: weak.tag, param: weak.param, label: weak.label, text: weak.text, file: weak.file, line: weak.line,
        advice: advise ? advise(weak) : 'Fix this before the rematch', hp: 0,
      });
    }
    if (weak) fixes.get(weak.text).hp += e.damage;
  });
  const broken = sim.events
    .map((e, i) => ({ e, weak: lines[i]?.weak }))
    .filter(({ e }) => e.kind === 'break' && e.target === loser)
    .map(({ e, weak }) => {
      const part = ctx.parts?.[loser]?.find((p) => p.id === e.part);
      return { kind: part?.kind || e.part, text: weak?.text || part?.finding?.text || '', label: weak?.label || '' };
    });
  return {
    winner,
    loser,
    method: sim.method,
    damage: [...byParam.values()].sort((x, y) => y.hp - x.hp),
    broken,
    fixes: [...fixes.values()].sort((x, y) => y.hp - x.hp).slice(0, 5),
  };
}
