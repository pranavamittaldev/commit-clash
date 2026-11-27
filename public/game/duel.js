// Two-player mode: each round both players pick a move in secret, then the
// round resolves with the same stat rules as the simulated fight (battle.js).
//
//   strike   a normal attack (can be dodged, can crit)
//   guard    blocks any strike for sure and builds meter, but doesn't attack
//   special  needs a full meter; double damage that goes through a guard
//
// Events use the same shape as simulate(), so the arena plays both the same way.
import { mulberry32, RULES, withPower, freshArmor, strikeArmor, ARMOR } from './battle.js';

const other = (side) => (side === 'a' ? 'b' : 'a');
const GUARD_METER = 10;
const BLOCKED_STRIKE_METER = 15;

export function createDuel(statsA, statsB, seed = 1, { maxTurns = 30 } = {}) {
  statsA = withPower(statsA);
  statsB = withPower(statsB);
  const d = {
    rng: mulberry32(seed),
    f: {
      a: { ...statsA, cur: statsA.hp, meter: 0, tiredSaid: false, lowSaid: false, armor: freshArmor(statsA.parts) },
      b: { ...statsB, cur: statsB.hp, meter: 0, tiredSaid: false, lowSaid: false, armor: freshArmor(statsB.parts) },
    },
    maxHp: { a: statsA.hp, b: statsB.hp },
    parts: { a: (statsA.parts || []).map((p) => ({ ...p })), b: (statsB.parts || []).map((p) => ({ ...p })) },
    maxTurns,
    turn: 0,
    over: false,
    winner: null,
    method: null,
    events: [],
  };
  emit(d, { kind: 'open', actor: 'a', target: 'b' });
  return d;
}

export const canSpecial = (d, side) => !d.over && d.f[side].meter >= 100;

function emit(d, e, out) {
  const ev = {
    turn: d.turn, damage: 0, ...e,
    hp: { a: d.f.a.cur, b: d.f.b.cur },
    meter: { a: Math.round(d.f.a.meter), b: Math.round(d.f.b.meter) },
  };
  d.events.push(ev);
  out?.push(ev);
  return ev;
}

function attack(d, side, move, defenderGuards, out) {
  const atk = d.f[side], def = d.f[other(side)];
  const rng = d.rng;
  const fatigue = RULES.fatigue(d.turn, atk.stamina);
  if (!atk.tiredSaid && fatigue < 0.85) {
    atk.tiredSaid = true;
    emit(d, { kind: 'tired', actor: side, target: other(side) }, out);
  }
  let dmg = RULES.base(atk.attack) * (0.85 + rng() * 0.3) * RULES.mitigation(def.defense) * fatigue * RULES.power(atk.power);
  let kind = 'hit';
  if (move === 'special') {
    kind = 'special';
    atk.meter = 0;
    dmg *= 2;
  } else {
    atk.meter = Math.min(100, atk.meter + RULES.meterPerAction(atk.special));
    if (defenderGuards) {
      kind = 'block';
      dmg *= 0.3;
      def.meter = Math.min(100, def.meter + BLOCKED_STRIKE_METER);
    } else if (rng() < RULES.dodge(def.speed, atk.speed)) {
      kind = 'dodge';
      dmg = 0;
    } else if (rng() < RULES.crit(atk.attack)) {
      kind = 'crit';
      dmg *= 1.6;
    }
  }
  const struck = ['hit', 'crit', 'special'].includes(kind) ? strikeArmor(def, rng) : null;
  if (struck) dmg *= ARMOR.exposed;
  dmg = kind === 'dodge' ? 0 : Math.max(1, Math.round(dmg));
  def.cur = Math.max(0, def.cur - dmg);
  if (dmg && kind !== 'block') def.meter = Math.min(100, def.meter + RULES.meterOnHurt);
  emit(d, { kind, actor: side, target: other(side), damage: dmg, ...(struck ? { part: struck.id } : {}) }, out);
  if (struck?.broke) emit(d, { kind: 'break', actor: side, target: other(side), part: struck.id }, out);
  if (def.cur > 0 && !def.lowSaid && def.cur / def.hp < 0.25) {
    def.lowSaid = true;
    emit(d, { kind: 'lowhp', actor: other(side), target: side }, out);
  }
  if (def.cur === 0) {
    d.over = true;
    d.winner = side;
    d.method = 'ko';
    emit(d, { kind: 'ko', actor: side, target: other(side) }, out);
  }
}

export function playRound(d, moveA, moveB) {
  if (d.over) return [];
  d.turn++;
  const out = [];
  const moves = {
    a: moveA === 'special' && !canSpecial(d, 'a') ? 'strike' : moveA,
    b: moveB === 'special' && !canSpecial(d, 'b') ? 'strike' : moveB,
  };

  if (moves.a === 'guard' && moves.b === 'guard') {
    d.f.a.meter = Math.min(100, d.f.a.meter + GUARD_METER);
    d.f.b.meter = Math.min(100, d.f.b.meter + GUARD_METER);
    emit(d, { kind: 'standoff', actor: 'a', target: 'b' }, out);
  } else {
    // Specials go first, then the faster fighter.
    const rank = (s) => (moves[s] === 'special' ? 1000 : 0) + d.f[s].speed + (d.rng() < 0.5 ? 0.1 : 0);
    const order = ['a', 'b'].filter((s) => moves[s] !== 'guard').sort((x, y) => rank(y) - rank(x));
    for (const side of order) {
      if (d.over) break;
      attack(d, side, moves[side], moves[other(side)] === 'guard', out);
    }
  }

  if (!d.over && d.turn >= d.maxTurns) {
    d.over = true;
    d.method = 'decision';
    const ra = d.f.a.cur / d.maxHp.a, rb = d.f.b.cur / d.maxHp.b;
    if (Math.abs(ra - rb) < 1e-9) {
      d.winner = 'draw';
      emit(d, { kind: 'draw', actor: 'a', target: 'b' }, out);
    } else {
      d.winner = ra > rb ? 'a' : 'b';
      emit(d, { kind: 'decision', actor: d.winner, target: other(d.winner) }, out);
    }
  }
  return out;
}
