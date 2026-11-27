// Turns a battle event into one line of ringside commentary.
//
// Two kinds of "because":
//  - a move that goes well quotes the mover's strength (a block quotes its
//    security evidence, a special its documentation, and so on);
//  - a blow that lands says why the defender got hurt: one of its located weak
//    spots, weakest parameter first ("Security breached: Possible AWS access key
//    in src/config.js at line 12").

const PARAM_FOR = {
  crit: ['codeQuality', 'Code quality'],
  block: ['security', 'Security'],
  dodge: ['architecture', 'Architecture'],
  special: ['documentation', 'Documentation'],
  tired: ['dependencies', 'Dependencies'],
  lowhp: ['maintainability', 'Maintainability'],
};

// What a landed blow exposes, per parameter (mirrors server/findings.js).
export const WEAK_LABELS = {
  security: 'Security breached',
  testing: 'No test cover',
  codeQuality: 'Messy code',
  architecture: 'Shaky structure',
  documentation: 'Undocumented',
  maintainability: 'Neglected',
  dependencies: 'Stale dependency',
};

const BAD_MOMENTS = new Set(['tired']);
const LANDS = new Set(['hit', 'crit', 'special']);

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

// Hands out each side's weak spots in turn: the weakest parameter's first
// finding, then the next weakest parameter's, and so on round the list, so a
// fight walks through a repo's real problems instead of repeating one.
export function makeWeakSpotPicker(ctx) {
  const queues = {};
  for (const side of ['a', 'b']) {
    const findings = ctx.findings?.[side] || {};
    const scores = ctx.scores?.[side] || {};
    // Weakest parameter first; parameters that scored well still have real
    // findings, so they join the rotation after the weak ones.
    const order = Object.keys(WEAK_LABELS)
      .filter((k) => findings[k]?.length)
      .sort((x, y) => (scores[x] ?? 0) - (scores[y] ?? 0));
    const seq = [];
    const depth = Math.max(0, ...order.map((k) => findings[k].length));
    for (let i = 0; i < depth; i++) for (const k of order) if (findings[k][i]) seq.push({ param: k, ...findings[k][i] });
    queues[side] = { seq, next: 0 };
  }
  return (side) => {
    const q = queues[side];
    if (!q || !q.seq.length) return null;
    const item = q.seq[q.next % q.seq.length];
    q.next++;
    return item;
  };
}

export const PART_NAMES = { shield: 'shield', helmet: 'helmet', gauntlets: 'gauntlets', mask: 'mask' };
const SHATTER_EFFECT = {
  shield: 'Its defense drops for the rest of the fight.',
  helmet: 'Its defense drops for the rest of the fight.',
  mask: 'Its guard drops for the rest of the fight.',
  gauntlets: 'Its punches lose power.',
};

const partOf = (e, ctx) => (e.part ? ctx.parts?.[e.target]?.find((p) => p.id === e.part) : null);
const asWeak = (part) => ({ ...part.finding, param: part.param, label: WEAK_LABELS[part.param], part: part.kind });

function weakSpot(e, ctx) {
  const part = partOf(e, ctx);
  if (part) return asWeak(part); // a blow on armour exposes exactly what the armour stands for
  if (!LANDS.has(e.kind) || !ctx.pick) return null;
  const spot = ctx.pick(e.target);
  return spot ? { ...spot, label: WEAK_LABELS[spot.param] } : null; // keeps tag and data for the taunts
}

// The line for an event, plus the weak spot it exposed (if a blow landed).
export function describe(e, ctx, rng = Math.random) {
  const X = ctx.names[e.actor];
  const Y = ctx.names[e.target];
  const weak = weakSpot(e, ctx);
  const cracked = weak?.part && e.kind !== 'break' ? ` ${Y}'s ${PART_NAMES[weak.part]} cracks.` : '';
  const why = weak ? `${cracked} ${weak.label}: ${sentence(weak.text)}` : '';
  let text;
  switch (e.kind) {
    case 'open':
      text = `The bell. ${ctx.names.a} and ${ctx.names.b} meet in the middle.`;
      break;
    case 'hit': {
      const lead = e.bonus ? `${X} is quicker and goes again. ` : '';
      text = lead + pick([
        `${X} lands a hit for ${e.damage}.`,
        `${X} connects: ${e.damage} damage.`,
        `${X} catches ${Y} for ${e.damage}.`,
      ], rng) + why;
      break;
    }
    case 'crit':
      text = `${X} finds an opening: a critical hit for ${e.damage}.${why || because(e.actor, 'crit', ctx, rng)}`;
      break;
    case 'block':
      text = `${Y} blocks most of it, taking ${e.damage}.${because(e.target, 'block', ctx, rng)}`;
      break;
    case 'dodge':
      text = `${Y} slips the punch.${because(e.target, 'dodge', ctx, rng)}`;
      break;
    case 'special':
      text = `${X} unleashes its special for ${e.damage}!${why || because(e.actor, 'special', ctx, rng)}`;
      break;
    case 'break':
      text = weak
        ? `${Y}'s ${PART_NAMES[weak.part]} shatters! ${weak.label}: ${sentence(weak.text)} ${SHATTER_EFFECT[weak.part] || ''}`.trim()
        : `${Y}'s armour shatters!`;
      break;
    case 'standoff':
      text = `${ctx.names.a} and ${ctx.names.b} both cover up and circle. Their meters build.`;
      break;
    case 'tired':
      text = `${X} is running out of steam.${because(e.actor, 'tired', ctx, rng)}`;
      break;
    case 'lowhp':
      text = `${X} is hurt but still standing.${because(e.actor, 'lowhp', ctx, rng)}`;
      break;
    case 'ko':
      text = `${Y} is down. ${X} wins by knockout in round ${e.turn}.`;
      break;
    case 'decision':
      text = `That's the final bell. ${X} wins on points with more health left.`;
      break;
    case 'draw':
      text = `That's the final bell, and nobody can split ${ctx.names.a} and ${ctx.names.b}. A draw.`;
      break;
    default:
      text = `${X} moves.`;
  }
  return { text, weak };
}

export function narrate(e, ctx, rng = Math.random) {
  return describe(e, ctx, rng).text;
}
