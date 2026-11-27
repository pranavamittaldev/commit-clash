// Trash talk. The fighters roast each other with the other repo's real
// weak spots (findings from server/findings.js), plus some all-purpose
// developer insults. Every line is short enough for a speech bubble.

const base = (p) => {
  const name = String(p || '').split('/').pop();
  return name.length > 28 ? `${name.slice(0, 27)}…` : name;
};
const pick = (list, rng) => list[Math.floor(rng() * list.length) % list.length];

// One or more ways to roast each kind of weak spot. `d` is the finding.
const ROASTS = {
  secret: [
    (d) => `Is that a ${d.kind} on line ${d.line} of ${base(d.file)}? Thanks, I'll take it.`,
    (d) => `${base(d.file)} leaks more than your guard does.`,
  ],
  sensitive: [(d) => `You committed ${base(d.file)}? Bold. Wrong, but bold.`],
  nolock: [() => 'No lockfile? Your dependencies are as loose as your footwork.'],
  nodependabot: [() => "Nobody watches your dependencies. Nobody's watching your left side either."],
  todo: [
    (d) => `Line ${d.line} of ${base(d.file)} says TODO. Add "learn to block" to it.`,
    (d) => `Still a TODO on line ${d.line}? Some things never get done. Like beating me.`,
  ],
  dup: [
    (d) => `You copy-pasted that move from ${base(d.other)} too, didn't you?`,
    () => 'Same code in two files. Same mistake twice.',
  ],
  branchy: [(d) => `${d.n} branches per function in ${base(d.file)}? That's not code, that's a hedge maze.`],
  longline: [(d) => `Line ${d.line} of ${base(d.file)} is ${d.length} characters long. Ever heard of Enter?`],
  mixed: [(d) => `Tabs and spaces in ${base(d.file)}? Pick a side. I picked your jaw.`],
  notests: [() => 'No tests at all? Bold strategy. Let\'s see how it works out.'],
  untested: [
    (d) => `${base(d.file)} has no tests. Neither does that chin.`,
    (d) => `Who tested ${base(d.file)}? Nobody. Who's testing you? Me.`,
  ],
  cifail: [(d) => `${d.failed} red CI runs. You're used to failing, then.`],
  noci: [() => "No CI? Nobody checks your work. Don't worry, I'll do it."],
  giant: [
    (d) => `${base(d.file)} is ${d.kb} KB. Lift with your legs.`,
    (d) => `${d.kb} KB in one file? No wonder you move so slow.`,
  ],
  crowd: [(d) => `${d.n} files in one folder? That room needs a bigger ring.`],
  rootloose: [(d) => `${d.n} files loose in your root. Tidy your corner.`],
  silent: [(d) => `${base(d.file)}: ${d.lines} lines, zero comments. I'll comment for you: ouch.`],
  noreadme: [() => 'No README? Then nobody will read about this loss either.'],
  shortreadme: [(d) => `${d.words} words of README. I've read longer error messages.`],
  nosetup: [() => "Your README never says how to run it. Lucky, since you can't."],
  nolicense: [() => "No license? Then I'm not even allowed to reuse your moves."],
  stale: [(d) => `Last push ${d.days} days ago? Wake up, it's fight night.`],
  idle: [() => 'Zero commits in 90 days. Were you training or napping?'],
  bus: [() => "One contributor? Who's going to carry you out of here?"],
  issues: [(d) => `${d.n} open issues, and I'm about to be one more.`],
  outdated: [
    (d) => `${d.name} ${d.spec}? My grandma runs ${d.latest}.`,
    (d) => `Still on ${d.name} ${d.spec}? Upgrade your guard while you're at it.`,
  ],
};

const LINES = {
  open: [
    (me, them) => `${them}? I've seen tidier repos in a tutorial.`,
    () => "Let's settle this like engineers. Loudly, and with no tests.",
    () => 'I hope your code is better than your odds.',
  ],
  hit: [
    () => "Feel that? That's technical debt.",
    () => "That one's going in the changelog.",
    () => 'Breaking change!',
    () => 'Hotfix, right to the face.',
  ],
  crit: [
    () => 'Clean code hits harder.',
    () => 'Critical! Like your open issues.',
    () => 'Refactored. Your face, I mean.',
  ],
  block: [
    () => "Blocked. That's what code review is for.",
    () => 'Is that your best commit?',
    () => 'Denied. Try again after your next release.',
  ],
  dodge: [
    () => 'Too slow. My folders are tidier than your footwork.',
    () => 'You swing like a failing build.',
    () => 'Missed. Was that punch written without tests?',
  ],
  special: [
    () => 'Read the docs! Chapter one: pain.',
    () => 'Documentation-powered punch, coming through.',
    () => "It's all in the README. You should have read it.",
  ],
  lowhp: [
    () => "I've survived worse merge conflicts.",
    () => 'Just a scratch. And a few failing tests.',
    () => 'Still standing. Like legacy code.',
  ],
  tired: [
    () => 'So... many... dependencies...',
    () => 'Hang on. Still installing node_modules.',
    () => "I'm not tired. I'm resolving dependencies.",
  ],
  standoff: [
    () => 'You blink first.',
    () => "I can wait. I've waited on CI longer than this.",
    () => 'Nice guard. Did you copy-paste it?',
  ],
  ko: [
    () => 'Merged. Branch deleted.',
    (me, them) => `git push --force. Goodnight, ${them}.`,
    () => 'Ship it.',
    () => "Closing this one as won't fix.",
  ],
  decision: [
    () => 'Passed review on points. I will take it.',
    () => 'Approved. Mostly by me.',
  ],
  draw: [() => 'Same branch, same time tomorrow.'],
  break: [
    () => 'Crack! Technical debt always comes due.',
    () => 'That armour was held together with TODOs.',
    () => 'Should have refactored that before the fight.',
  ],
};

// How often each moment gets a line, and who says it.
const RULES = {
  open: { chance: 1, speaker: 'actor', roast: 0.7 },
  hit: { chance: 0.4, speaker: 'actor', roast: 0.6 },
  crit: { chance: 0.7, speaker: 'actor', roast: 0.5 },
  special: { chance: 0.8, speaker: 'actor', roast: 0.3 },
  block: { chance: 0.45, speaker: 'target', roast: 0.3 },
  dodge: { chance: 0.45, speaker: 'target', roast: 0.3 },
  lowhp: { chance: 0.7, speaker: 'actor', roast: 0 },
  tired: { chance: 0.7, speaker: 'actor', roast: 0 },
  standoff: { chance: 0.6, speaker: 'random', roast: 0.4 },
  ko: { chance: 1, speaker: 'actor', roast: 0.3 },
  decision: { chance: 1, speaker: 'actor', roast: 0.2 },
  draw: { chance: 1, speaker: 'actor', roast: 0 },
  break: { chance: 0.9, speaker: 'actor', roast: 0.6 },
};

// Pick a line nobody has said yet this fight; repeat only once all are used.
function fresh(lines, ctx, rng) {
  if (!ctx.said) ctx.said = new Set();
  const unsaid = lines.filter((l) => l && !ctx.said.has(l));
  const choice = pick(unsaid.length ? unsaid : lines.filter(Boolean), rng);
  if (choice) ctx.said.add(choice);
  return choice || null;
}

function roastFor(side, ctx, rng, weak) {
  // Prefer the weak spot the commentary just exposed, so talk and blow match.
  const finding = weak && weak.tag ? weak : pick(Object.values(ctx.findings?.[side] || {}).flat().filter((f) => ROASTS[f.tag]), rng);
  if (!finding || !ROASTS[finding.tag]) return null;
  const lines = ROASTS[finding.tag].map((fn) => fn(finding));
  const unsaid = lines.filter((l) => !ctx.said?.has(l));
  return unsaid.length ? fresh(unsaid, ctx, rng) : null; // a used-up roast falls back to a stock line
}

/**
 * @returns {{ side: 'a'|'b', text: string } | null}
 * @param weak the weak spot this event exposed (from commentary.describe), if any
 */
export function taunt(e, ctx, rng = Math.random, weak = null) {
  const rule = RULES[e.kind];
  if (!rule || rng() >= rule.chance) return null;
  const other = (s) => (s === 'a' ? 'b' : 'a');
  const side = rule.speaker === 'target' ? e.target : rule.speaker === 'random' ? (rng() < 0.5 ? 'a' : 'b') : e.actor;
  const me = ctx.names[side], them = ctx.names[other(side)];
  let text = rng() < rule.roast ? roastFor(other(side), ctx, rng, side === e.actor ? weak : null) : null;
  if (!text) text = fresh(LINES[e.kind].map((fn) => fn(me, them)), ctx, rng);
  return text ? { side, text } : null;
}
