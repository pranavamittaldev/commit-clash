// Turns a battle event into one line of ringside commentary. Where a move is
// explained by a stat, the line quotes the real evidence behind that stat, so
// the fight doubles as the code review.

const PARAM_FOR = {
  crit: ['codeQuality', 'Code quality'],
  block: ['security', 'Security'],
  dodge: ['architecture', 'Architecture'],
  special: ['documentation', 'Documentation'],
  tired: ['dependencies', 'Dependencies'],
  lowhp: ['maintainability', 'Maintainability'],
  soak: ['testing', 'Testing'],
};

// Moves that go well for the fighter quote strengths; moments that go badly quote weaknesses.
const BAD_MOMENTS = new Set(['soak', 'tired']);

const pick = (list, rng) => list[Math.floor(rng() * list.length) % list.length];
const sentence = (s) => (/[.!?]$/.test(s) ? s : `${s}.`);

// Rough tone of an evidence line from scoring.js: 'good', 'bad' or 'neutral'.
export function tone(s) {
  if (/^no (secrets|giant)/i.test(s)) return 'good';
  if (/^no |\bnot\b|no setup|bus factor|giant files? over|possible committed|sensitive files|copy-pasted/i.test(s)) return 'bad';
  if (/^(has |ships |ci: |dependabot|versions pinned|license: |small codebase)|test files? for|readme: \d+ words, with/i.test(s)) return 'good';
  return 'neutral';
}

function because(side, kind, ctx, rng) {
  const [key, label] = PARAM_FOR[kind];
  const all = ctx.evidence?.[side]?.[key] || [];
  const want = BAD_MOMENTS.has(kind) ? 'bad' : 'good';
  const items = [all.filter((s) => tone(s) === want), all.filter((s) => tone(s) === 'neutral')].find((l) => l.length);
  if (!items) return '';
  const score = ctx.scores?.[side]?.[key];
  return ` ${label}${score != null ? ` ${score}/10` : ''}: ${sentence(pick(items, rng))}`;
}

export function narrate(e, ctx, rng = Math.random) {
  const X = ctx.names[e.actor];
  const Y = ctx.names[e.target];
  switch (e.kind) {
    case 'open':
      return `The bell. ${ctx.names.a} and ${ctx.names.b} meet in the middle.`;
    case 'hit': {
      const line = pick([
        `${X} lands a hit for ${e.damage}.`,
        `${X} connects: ${e.damage} damage.`,
        `${X} catches ${Y} for ${e.damage}.`,
      ], rng);
      const lead = e.bonus ? `${X} is quicker and goes again. ` : '';
      // A hard hit on a repo with thin tests gets called out.
      const soft = (ctx.scores?.[e.target]?.testing ?? 10) < 5 && rng() < 0.6;
      return lead + line + (soft ? ` Nothing to absorb it.${because(e.target, 'soak', ctx, rng)}` : '');
    }
    case 'crit':
      return `${X} finds an opening: a critical hit for ${e.damage}.${because(e.actor, 'crit', ctx, rng)}`;
    case 'block':
      return `${Y} blocks most of it, taking ${e.damage}.${because(e.target, 'block', ctx, rng)}`;
    case 'dodge':
      return `${Y} slips the punch.${because(e.target, 'dodge', ctx, rng)}`;
    case 'special':
      return `${X} unleashes its special for ${e.damage}!${because(e.actor, 'special', ctx, rng)}`;
    case 'standoff':
      return `${ctx.names.a} and ${ctx.names.b} both cover up and circle. Their meters build.`;
    case 'tired':
      return `${X} is running out of steam.${because(e.actor, 'tired', ctx, rng)}`;
    case 'lowhp':
      return `${X} is hurt but still standing.${because(e.actor, 'lowhp', ctx, rng)}`;
    case 'ko':
      return `${Y} is down. ${X} wins by knockout in round ${e.turn}.`;
    case 'decision':
      return `That's the final bell. ${X} wins on points with more health left.`;
    case 'draw':
      return `That's the final bell, and nobody can split ${ctx.names.a} and ${ctx.names.b}. A draw.`;
    default:
      return `${X} moves.`;
  }
}
