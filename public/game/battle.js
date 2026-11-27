// The fight, as pure data. No DOM, no timers: simulate() returns the whole bout
// as a list of events, which the arena then plays back. Seeded, so the same
// matchup always replays the same fight and a rematch just changes the seed.
//
// Stats (from scoring.toFighter):
//   hp      maintainability  how much punishment it can take
//   attack  code quality     damage, and the chance of a critical hit
//   defense testing          soaks a share of every hit
//   speed   architecture     who strikes first, dodges, and extra attacks
//   guard   security         chance to block (most of) a hit
//   special documentation    how fast the special meter fills
//   stamina dependencies     how slowly it tires as the bout goes on

export function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedFrom(text) {
  let h = 0x811c9dc5; // FNV-1a
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const other = (side) => (side === 'a' ? 'b' : 'a');

export const RULES = {
  meterPerAction: (special) => 8 + special / 12,
  meterOnHurt: 5,
  dodge: (defSpeed, atkSpeed) => clamp(0.06 + (defSpeed - atkSpeed) / 300, 0.02, 0.25),
  crit: (attack) => clamp(0.05 + (attack - 50) / 500, 0.02, 0.2),
  block: (guard) => clamp(guard / 400, 0.02, 0.28),
  bonusAction: (fast, slow) => clamp((fast - slow) / 250, 0, 0.2),
  base: (attack) => attack * 0.22 + 8,
  mitigation: (defense) => 100 / (100 + defense * 0.7),
  fatigue: (turn, stamina) => Math.max(0.65, 1 - (turn * (110 - stamina)) / 2500),
};

export function simulate(statsA, statsB, { seed = 1, maxTurns = 30 } = {}) {
  const rng = mulberry32(seed);
  const f = {
    a: { ...statsA, cur: statsA.hp, meter: 0, tiredSaid: false, lowSaid: false },
    b: { ...statsB, cur: statsB.hp, meter: 0, tiredSaid: false, lowSaid: false },
  };
  const events = [];
  let turn = 0;
  const snap = () => ({ hp: { a: f.a.cur, b: f.b.cur }, meter: { a: Math.round(f.a.meter), b: Math.round(f.b.meter) } });
  const push = (e) => events.push({ turn, damage: 0, ...e, ...snap() });

  const act = (side, bonus) => {
    const atk = f[side], def = f[other(side)];
    atk.meter = Math.min(100, atk.meter + RULES.meterPerAction(atk.special));
    const fatigue = RULES.fatigue(turn, atk.stamina);
    if (!atk.tiredSaid && fatigue < 0.85) {
      atk.tiredSaid = true;
      push({ kind: 'tired', actor: side, target: other(side) });
    }
    let dmg = RULES.base(atk.attack) * (0.85 + rng() * 0.3) * RULES.mitigation(def.defense) * fatigue;
    let kind = 'hit';
    if (atk.meter >= 100) {
      kind = 'special';
      atk.meter = 0;
      dmg *= 2;
    } else if (rng() < RULES.dodge(def.speed, atk.speed)) {
      kind = 'dodge';
      dmg = 0;
    } else {
      if (rng() < RULES.crit(atk.attack)) { kind = 'crit'; dmg *= 1.6; }
      if (rng() < RULES.block(def.guard)) { kind = 'block'; dmg *= 0.4; }
    }
    dmg = kind === 'dodge' ? 0 : Math.max(1, Math.round(dmg));
    def.cur = Math.max(0, def.cur - dmg);
    if (dmg) def.meter = Math.min(100, def.meter + RULES.meterOnHurt);
    push({ kind, actor: side, target: other(side), damage: dmg, bonus });
    if (def.cur > 0 && !def.lowSaid && def.cur / def.hp < 0.25) {
      def.lowSaid = true;
      push({ kind: 'lowhp', actor: other(side), target: side });
    }
    return def.cur === 0;
  };

  push({ kind: 'open', actor: 'a', target: 'b' });

  for (turn = 1; turn <= maxTurns; turn++) {
    const first = f.a.speed === f.b.speed ? (rng() < 0.5 ? 'a' : 'b') : f.a.speed > f.b.speed ? 'a' : 'b';
    const order = [first, other(first)];
    if (rng() < RULES.bonusAction(f[first].speed, f[other(first)].speed)) order.push(first);
    for (let i = 0; i < order.length; i++) {
      const side = order[i];
      if (act(side, i === 2)) {
        push({ kind: 'ko', actor: side, target: other(side) });
        return { winner: side, method: 'ko', turns: turn, events, maxHp: { a: statsA.hp, b: statsB.hp } };
      }
    }
  }

  turn = maxTurns;
  const ra = f.a.cur / statsA.hp, rb = f.b.cur / statsB.hp;
  if (Math.abs(ra - rb) < 1e-9) {
    push({ kind: 'draw', actor: 'a', target: 'b' });
    return { winner: 'draw', method: 'decision', turns: maxTurns, events, maxHp: { a: statsA.hp, b: statsB.hp } };
  }
  const winner = ra > rb ? 'a' : 'b';
  push({ kind: 'decision', actor: winner, target: other(winner) });
  return { winner, method: 'decision', turns: maxTurns, events, maxHp: { a: statsA.hp, b: statsB.hp } };
}
