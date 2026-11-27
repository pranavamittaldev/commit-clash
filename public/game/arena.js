// Plays a simulated bout on a canvas and keeps the HUD and commentary in step.
import { drawFighter, blendPose } from './fighters.js';
import { describe, makeWeakSpotPicker } from './commentary.js';
import { taunt } from './taunts.js';
import { mulberry32 } from './battle.js';

const DURATION = { open: 1500, hit: 950, crit: 1150, block: 950, dodge: 950, special: 1800, tired: 1200, lowhp: 1200, ko: 2400, decision: 2000, draw: 2000, standoff: 1300, break: 1300 };
const IMPACT = 0.45; // share of an attack event at which the blow lands
const ATTACKS = new Set(['hit', 'crit', 'block', 'dodge', 'special']);
const ease = (t) => 1 - (1 - t) ** 3;
const seg = (p, a, b) => Math.min(1, Math.max(0, (p - a) / (b - a)));

function tokens() {
  const css = getComputedStyle(document.documentElement);
  const v = (name) => css.getPropertyValue(name).trim();
  return {
    paper: v('--color-paper'), paper2: v('--color-paper-2'), paper3: v('--color-paper-3'),
    ink: v('--color-ink'), ink2: v('--color-ink-2'), muted: v('--color-muted'), rule: v('--color-rule'),
    accent: v('--color-accent'), accentDeep: v('--color-accent-deep'), accentInk: v('--color-accent-ink'),
    display: v('--font-display'), body: v('--font-body'),
  };
}

// Which pose each fighter holds at progress p (0..1) through event e.
function posesAt(e, p, final) {
  const P = { a: ['idle', 'idle', 0], b: ['idle', 'idle', 0] }; // [from, to, t]
  if (final) return final;
  if (!e) return P;
  const atk = e.actor, def = e.target;
  if (ATTACKS.has(e.kind)) {
    if (e.kind === 'special' && p < 0.4) P[atk] = ['idle', 'charge', ease(seg(p, 0, 0.15))];
    else {
      const s = e.kind === 'special' ? 0.4 : 0;
      if (p < s + 0.28) P[atk] = [e.kind === 'special' ? 'charge' : 'idle', 'windup', ease(seg(p, s, s + 0.28))];
      else if (p < IMPACT + 0.05) P[atk] = ['windup', 'strike', ease(seg(p, s + 0.28, IMPACT + 0.05))];
      else if (p < 0.72) P[atk] = ['strike', 'strike', 1];
      else P[atk] = ['strike', 'idle', ease(seg(p, 0.72, 1))];
    }
    const react = e.kind === 'block' ? 'block' : e.kind === 'dodge' ? 'dodge' : 'hit';
    const start = e.kind === 'block' || e.kind === 'dodge' ? IMPACT - 0.15 : IMPACT;
    if (p < start) P[def] = ['idle', react, e.kind === 'block' || e.kind === 'dodge' ? ease(seg(p, start - 0.12, start)) : 0];
    else if (p < 0.75) P[def] = ['idle', react, ease(seg(p, start, start + 0.08))];
    else P[def] = [react, 'idle', ease(seg(p, 0.75, 1))];
  } else if (e.kind === 'ko') {
    P[atk] = ['idle', 'win', ease(seg(p, 0.3, 0.6))];
    P[def] = ['hit', 'ko', ease(seg(p, 0, 0.45))];
  } else if (e.kind === 'decision') {
    P[atk] = ['idle', 'win', ease(seg(p, 0.2, 0.5))];
  } else if (e.kind === 'standoff') {
    const cover = p < 0.5 ? ease(seg(p, 0, 0.3)) : 1 - ease(seg(p, 0.7, 1));
    P.a = ['idle', 'block', cover];
    P.b = ['idle', 'block', cover];
  }
  return P;
}

export class Arena {
  constructor(root, { onEnd, onEvent, onPlayState } = {}) {
    this.root = root;
    this.canvas = root.querySelector('[data-canvas]');
    this.ctx = this.canvas.getContext('2d');
    this.call = root.querySelector('[data-call]');
    this.tauntEl = root.querySelector('[data-taunt]');
    this.log = root.querySelector('[data-log]');
    this.overlay = root.querySelector('[data-overlay]');
    this.overlayText = root.querySelector('[data-overlay-text]');
    this.startBtn = root.querySelector('[data-start]');
    this.pauseBtn = root.querySelector('[data-pause]');
    this.speedBtn = root.querySelector('[data-speed]');
    this.skipBtn = root.querySelector('[data-skip]');
    this.round = root.querySelector('[data-round]');
    this.onEnd = onEnd;
    this.onEvent = onEvent;
    this.onPlayState = onPlayState; // (running) => void, for sound to follow Play and Pause
    this.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.colors = tokens();
    this.speed = 1;
    this.running = false;
    this.raf = 0;
    this.effects = [];

    this.resize = this.resize.bind(this);
    this.frame = this.frame.bind(this);
    this.onVisibility = () => { if (document.hidden && this.running) this.pause(); };
    this.ro = new ResizeObserver(this.resize);
    this.ro.observe(this.canvas);
    document.addEventListener('visibilitychange', this.onVisibility);

    this.startBtn.addEventListener('click', () => (this.done ? this.replay() : this.play()));
    this.pauseBtn.addEventListener('click', () => (this.running ? this.pause() : this.play()));
    this.speedBtn.addEventListener('click', () => {
      this.speed = this.speed === 1 ? 2 : 1;
      this.speedBtn.setAttribute('aria-pressed', String(this.speed === 2));
    });
    this.skipBtn.addEventListener('click', () => this.skip());
    document.fonts?.load(`400 48px ${this.colors.display}`).then(() => this.draw(), () => {});
  }

  // Commentary, the weak spot each blow exposed, and the trash talk, all worked
  // out up front from seeded generators so a replay says exactly the same things.
  setNarration(ctx, seed) {
    this.names = ctx.names;
    this.narrCtx = { ...ctx, pick: makeWeakSpotPicker(ctx), said: new Set() };
    this.narrRng = mulberry32(seed ^ 0x9e3779b9);
    this.tauntRng = mulberry32(seed ^ 0x51ed270b);
    this.lines = [];
  }

  narrateMore(events) {
    for (const e of events) {
      const d = describe(e, this.narrCtx, this.narrRng);
      this.lines.push({ text: d.text, weak: d.weak, taunt: taunt(e, this.narrCtx, this.tauntRng, d.weak) });
    }
  }

  load(sim, ctx, seed) {
    this.live = false;
    this.sim = sim;
    this.setNarration({ ...ctx, parts: this.sim.parts || { a: [], b: [] } }, seed);
    this.narrateMore(sim.events);
    this.replay(false);
  }

  // Two-player mode: the bout grows round by round. `duel` comes from duel.js;
  // call push() with each round's events. onIdle fires when the arena has
  // played everything it has and is waiting for the players.
  loadLive(duel, ctx, seed, onIdle) {
    this.live = true;
    this.onIdle = onIdle;
    this.sim = duel;
    this.setNarration({ ...ctx, parts: this.sim.parts || { a: [], b: [] } }, seed);
    this.narrateMore(duel.events);
    this.replay(false);
    this.startBtn.textContent = 'Ring the bell';
  }

  push(events) {
    this.narrateMore(events);
    if (this.waiting && events.length) {
      this.waiting = false;
      this.idx++;
      this.t = 0;
    }
  }

  replay(autoplay = true) {
    this.idx = 0;
    this.t = 0;
    this.applied = -1;
    this.done = false;
    this.waiting = false;
    this.finalPoses = null;
    this.effects = [];
    this.log.replaceChildren();
    this.call.textContent = '';
    if (this.tauntEl) this.tauntEl.textContent = '';
    this.setHud({ a: this.sim.maxHp.a, b: this.sim.maxHp.b }, { a: 0, b: 0 });
    this.armor = Object.fromEntries(['a', 'b'].map((s) => [s, (this.sim.parts?.[s] || []).map((p) => ({ id: p.id, kind: p.kind, max: p.durability, cracks: 0, broken: false }))]));
    this.showArmor();
    this.round.textContent = 'Round 1';
    this.overlayText.textContent = '';
    this.startBtn.textContent = 'Start the fight';
    this.overlay.hidden = false;
    this.pauseBtn.disabled = true;
    this.skipBtn.disabled = Boolean(this.live && !this.sim.over);
    this.draw();
    if (autoplay) this.play();
  }

  play() {
    if (this.done) return;
    this.overlay.hidden = true;
    this.running = true;
    this.pauseBtn.disabled = false;
    this.pauseBtn.textContent = 'Pause';
    this.onPlayState?.(true);
    this.last = performance.now();
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.frame);
  }

  pause() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.pauseBtn.textContent = 'Play';
    this.onPlayState?.(false);
  }

  skip() {
    if (this.done) return;
    // Skipping applies everything at once: quiet, except the final event.
    const last = this.sim.events.length - 1;
    for (let i = Math.max(0, this.applied + 1); i <= last; i++) this.apply(i, i < last);
    this.idx = this.sim.events.length - 1;
    this.t = 1;
    this.effects = [];
    this.finish();
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  // ---------- state ----------

  setHud(hp, meter) {
    for (const s of ['a', 'b']) {
      this.root.querySelector(`[data-hp="${s}"]`).style.setProperty('--v', hp[s] / this.sim.maxHp[s]);
      this.root.querySelector(`[data-hpnum="${s}"]`).textContent = hp[s];
      this.root.querySelector(`[data-meter="${s}"]`).style.setProperty('--v', meter[s] / 100);
    }
  }

  // Commit event i: commentary, log, HUD.
  apply(i, quiet = false) {
    if (i <= this.applied) return;
    this.applied = i;
    const e = this.sim.events[i];
    const { text, taunt: talk } = this.lines[i];
    const li = document.createElement('li');
    li.textContent = text;
    li.dataset.side = e.actor;
    this.log.append(li);
    this.call.textContent = text;
    this.call.dataset.side = e.actor;
    if (talk) {
      const said = `${this.names[talk.side]}: “${talk.text}”`;
      const tli = document.createElement('li');
      tli.className = 'log__taunt';
      tli.dataset.side = talk.side;
      tli.textContent = said;
      this.log.append(tli);
      if (this.tauntEl) { this.tauntEl.textContent = said; this.tauntEl.dataset.side = talk.side; }
    } else if (this.tauntEl && ['open', 'ko', 'decision', 'draw'].includes(e.kind)) {
      this.tauntEl.textContent = '';
    }
    this.setHud(e.hp, e.meter);
    if (e.part) {
      const piece = this.armor[e.target].find((p) => p.id === e.part);
      if (piece) { if (e.kind === 'break') piece.broken = true; else piece.cracks = Math.min(piece.max, piece.cracks + 1); }
      this.showArmor();
    }
    if (e.turn) this.round.textContent = `Round ${e.turn}`;
    this.onEvent?.(e, this.lines[i], { quiet });
  }

  finish() {
    this.done = true;
    this.running = false;
    cancelAnimationFrame(this.raf);
    const { winner, method } = this.sim;
    const loser = winner === 'a' ? 'b' : 'a';
    this.finalPoses = winner === 'draw'
      ? { a: ['idle', 'idle', 0], b: ['idle', 'idle', 0] }
      : { [winner]: ['win', 'win', 1], [loser]: [method === 'ko' ? 'ko' : 'idle', method === 'ko' ? 'ko' : 'idle', 1] };
    this.overlayText.textContent = winner === 'draw'
      ? 'A draw'
      : `${this.names[winner]} wins ${method === 'ko' ? 'by knockout' : 'on points'}`;
    this.startBtn.textContent = 'Watch it again';
    this.overlay.hidden = false;
    this.pauseBtn.disabled = true;
    this.skipBtn.disabled = true;
    this.draw();
    this.onEnd?.(this.sim);
  }

  // ---------- loop ----------

  frame(now) {
    const dt = Math.min(100, Math.max(0, now - this.last)) * this.speed;
    this.last = now;
    if (this.waiting) {
      this.effects = this.effects.filter((fx) => now - fx.born < fx.life);
      this.draw(now);
      if (this.running) this.raf = requestAnimationFrame(this.frame);
      return;
    }
    const e = this.sim.events[this.idx];
    const dur = DURATION[e.kind] || 1000;
    this.t += dt / dur;

    // Attacks commit at impact; everything else commits as it starts.
    const commitAt = ATTACKS.has(e.kind) ? IMPACT : 0;
    if (this.applied < this.idx && this.t > commitAt) {
      this.apply(this.idx);
      this.spawn(e, this.lines[this.idx]);
    }
    if (this.t >= 1) {
      if (this.idx >= this.sim.events.length - 1) {
        if (this.live && !this.sim.over) {
          this.waiting = true;
          this.t = 1;
          this.onIdle?.();
          if (this.running) this.raf = requestAnimationFrame(this.frame);
          return;
        }
        this.finish();
        return;
      }
      this.idx++;
      this.t = 0;
    }
    this.effects = this.effects.filter((fx) => now - fx.born < fx.life);
    this.draw(now);
    if (this.running) this.raf = requestAnimationFrame(this.frame);
  }

  // HUD line under each health bar: what armour is left and how cracked.
  showArmor() {
    for (const s of ['a', 'b']) {
      const el = this.root.querySelector('[data-armor="' + s + '"]');
      if (!el) continue;
      const pieces = this.armor?.[s] || [];
      el.textContent = pieces.length
        ? 'Armour: ' + pieces.map((p) => (p.broken ? p.kind + ' broken' : p.kind + ' ' + (p.max - p.cracks) + ' of ' + p.max)).join(', ')
        : 'No breakable armour';
    }
  }

  spawn(e, line) {
    const now = performance.now();
    if (line?.weak) {
      this.effects = this.effects.filter((fx) => fx.type !== 'tag'); // one weak spot on show at a time
      const label = e.kind === 'break' && line.weak.part ? line.weak.part[0].toUpperCase() + line.weak.part.slice(1) + ' broken' : line.weak.label;
      this.effects.push({ type: 'tag', side: e.target, text: label, born: now, life: e.kind === 'break' ? 2200 : 1700 });
    }
    if (line?.taunt) {
      // A fighter says one thing at a time: the new line replaces the old bubble.
      this.effects = this.effects.filter((fx) => !(fx.type === 'bubble' && fx.side === line.taunt.side));
      this.effects.push({ type: 'bubble', side: line.taunt.side, text: line.taunt.text, born: now, life: 2900 });
    }
    const { W, H } = this.dims();
    const defX = e.target === 'a' ? W * 0.36 : W * 0.64;
    const side = e.target === 'a' ? 1 : -1; // from the defender toward the attacker
    const x = defX + side * H * 0.06, y = H * 0.48;
    if (e.kind === 'dodge') this.effects.push({ type: 'whoosh', x: defX, y, dir: -side, born: now, life: 500 });
    else if (ATTACKS.has(e.kind)) {
      this.effects.push({ type: 'burst', x, y, big: e.kind === 'crit' || e.kind === 'special', blocked: e.kind === 'block', born: now, life: 420 });
      this.effects.push({ type: 'num', x, y: y - H * 0.12, text: String(e.damage), crit: e.kind === 'crit', born: now, life: 900 });
      if (e.kind === 'crit' || e.kind === 'special') this.effects.push({ type: 'shake', born: now, life: 260 });
    }
    if (e.kind === 'break') {
      this.effects.push({ type: 'shatter', side: e.target, born: now, life: 800 });
      this.effects.push({ type: 'shake', born: now, life: 300 });
    }
    if (e.kind === 'ko') {
      this.effects.push({ type: 'banner', text: 'KO', side: null, born: now, life: 2400 });
      this.effects.push({ type: 'shake', born: now, life: 400 });
    }
  }

  // ---------- drawing ----------

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.bg = null;
    this.draw();
  }

  dims() {
    const r = this.canvas.getBoundingClientRect();
    return { W: r.width, H: r.height };
  }

  background(W, H) {
    if (this.bg && this.bg.width === this.canvas.width) return this.bg;
    const c = this.colors;
    const off = document.createElement('canvas');
    off.width = this.canvas.width;
    off.height = this.canvas.height;
    const g = off.getContext('2d');
    g.setTransform(this.canvas.width / W, 0, 0, this.canvas.height / H, 0, 0);
    const ground = H * 0.82;
    g.fillStyle = c.paper;
    g.fillRect(0, 0, W, H);
    // ropes and posts
    g.strokeStyle = c.rule;
    g.lineWidth = Math.max(2, H * 0.008);
    for (const k of [0.36, 0.46, 0.56]) {
      g.beginPath();
      g.moveTo(W * 0.06, H * k);
      g.lineTo(W * 0.94, H * k);
      g.stroke();
    }
    g.fillStyle = c.accent;
    g.fillRect(W * 0.05, H * 0.3, W * 0.012, ground - H * 0.3);
    g.fillStyle = c.ink;
    g.fillRect(W * 0.938, H * 0.3, W * 0.012, ground - H * 0.3);
    // canvas floor with a dot screen that fades toward the back
    g.fillStyle = c.paper2;
    g.fillRect(0, ground, W, H - ground);
    const cell = Math.max(8, H * 0.03);
    g.fillStyle = c.accent;
    for (let y = ground + cell * 0.6; y < H; y += cell) {
      const fade = (y - ground) / (H - ground);
      const r = cell * 0.28 * fade;
      if (r < 0.4) continue;
      for (let x = (Math.round(y / cell) % 2) * cell * 0.5; x < W; x += cell) {
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.fillStyle = c.ink;
    g.fillRect(0, ground - 1.5, W, 3);
    this.bg = off;
    return off;
  }

  draw(now = performance.now()) {
    const { W, H } = this.dims();
    if (!W || !H || !this.sim) return;
    const ctx = this.ctx, c = this.colors;
    ctx.save();
    const shake = !this.still && this.effects.find((fx) => fx.type === 'shake');
    if (shake) {
      const k = 1 - (now - shake.born) / shake.life;
      ctx.translate((Math.random() - 0.5) * H * 0.02 * k, (Math.random() - 0.5) * H * 0.02 * k);
    }
    ctx.clearRect(-20, -20, W + 40, H + 40);
    ctx.drawImage(this.background(W, H), 0, 0, W, H);

    const e = this.sim.events[this.idx];
    const p = this.still && e && ATTACKS.has(e.kind) ? (this.t < IMPACT ? 0.2 : this.t < 0.75 ? 0.6 : 1) : this.t;
    const P = posesAt(this.done ? null : e, p, this.finalPoses);
    const ground = H * 0.82, size = H * 0.5, gap = W * 0.28;
    const glowFor = (s) => (e && e.kind === 'special' && e.actor === s && !this.done ? Math.max(0, 1 - Math.abs(p - 0.3) / 0.3) : 0);
    const time = now / 1000;
    // the attacker is drawn last so its punch overlaps the defender
    const order = e && e.actor === 'a' ? ['b', 'a'] : ['a', 'b'];
    for (const s of order) {
      const [from, to, t] = P[s];
      drawFighter(ctx, {
        x: s === 'a' ? W * 0.36 : W * 0.64, ground, size, gap, facing: s === 'a' ? 1 : -1,
        pose: blendPose(from, to, t), time, still: this.still, glow: glowFor(s), armor: this.armor?.[s],
        colors: { ink: c.ink, ink2: c.ink2, paper: c.paper, metal: c.ink2, corner: s === 'a' ? c.accent : c.muted },
      });
    }

    for (const fx of this.effects) this.drawEffect(fx, now, W, H);
    ctx.restore();
  }

  drawEffect(fx, now, W, H) {
    const ctx = this.ctx, c = this.colors;
    const k = Math.min(1, (now - fx.born) / fx.life);
    if (k < 0) return;
    ctx.save();
    if (fx.type === 'burst') {
      const n = fx.big ? 16 : 11;
      const r0 = H * 0.03, r1 = H * (fx.big ? 0.16 : 0.1) * (this.still ? 1 : 0.5 + ease(k) * 0.5);
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = fx.blocked ? c.ink : c.accent;
      ctx.lineWidth = Math.max(2, H * (fx.big ? 0.012 : 0.008));
      ctx.lineCap = 'round';
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + (i % 2) * 0.2;
        const len = i % 2 ? r1 : r1 * 0.7;
        ctx.beginPath();
        ctx.moveTo(fx.x + Math.cos(a) * r0, fx.y + Math.sin(a) * r0);
        ctx.lineTo(fx.x + Math.cos(a) * len, fx.y + Math.sin(a) * len);
        ctx.stroke();
      }
      if (fx.blocked) {
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, r0 * 2, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (fx.type === 'num') {
      ctx.globalAlpha = 1 - k * k;
      ctx.font = `700 ${Math.round(H * (fx.crit ? 0.075 : 0.055))}px ${c.body}`;
      ctx.textAlign = 'center';
      ctx.lineWidth = Math.max(3, H * 0.01);
      ctx.strokeStyle = c.paper;
      const y = fx.y - (this.still ? 0 : ease(k) * H * 0.08);
      ctx.strokeText(fx.text, fx.x, y);
      ctx.fillStyle = fx.crit ? c.accentDeep : c.ink;
      ctx.fillText(fx.text, fx.x, y);
    } else if (fx.type === 'whoosh') {
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = c.ink2;
      ctx.lineWidth = Math.max(2, H * 0.006);
      for (let i = 0; i < 4; i++) {
        const y = fx.y - H * 0.1 + i * H * 0.07;
        ctx.beginPath();
        ctx.moveTo(fx.x + fx.dir * H * 0.12, y);
        ctx.lineTo(fx.x + fx.dir * H * (0.26 + i * 0.03), y);
        ctx.stroke();
      }
    } else if (fx.type === 'banner') {
      const fade = k < 0.15 ? k / 0.15 : k > 0.8 ? (1 - k) / 0.2 : 1;
      ctx.globalAlpha = Math.max(0, fade);
      const size = Math.round(H * (fx.text === 'KO' ? 0.26 : 0.13));
      ctx.font = `400 ${size}px ${c.display}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const x = fx.side === 'a' ? W * 0.3 : fx.side === 'b' ? W * 0.7 : W / 2;
      const y = H * (fx.text === 'KO' ? 0.22 : 0.18);
      ctx.lineWidth = Math.max(4, size * 0.08);
      ctx.strokeStyle = c.paper;
      ctx.strokeText(fx.text, x, y);
      ctx.fillStyle = fx.text === 'KO' ? c.accent : c.ink;
      ctx.fillText(fx.text, x, y);
    } else if (fx.type === 'tag') {
      // What the blow exposed, over the defender's head: "Security breached".
      const fade = k > 0.75 ? (1 - k) / 0.25 : Math.min(1, k / 0.1);
      ctx.globalAlpha = Math.max(0, fade);
      const size = Math.max(12, Math.round(H * 0.034));
      ctx.font = `700 ${size}px ${c.body}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const w = ctx.measureText(fx.text).width + size * 1.2, h = size * 1.8;
      const x = Math.min(W - w / 2 - 4, Math.max(w / 2 + 4, fx.side === 'a' ? W * 0.36 : W * 0.64));
      const y = H * 0.21 - (this.still ? 0 : ease(k) * H * 0.02); // above the damage number
      ctx.fillStyle = c.ink;
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y - h / 2, w, h, 3);
      ctx.fill();
      ctx.fillStyle = c.paper;
      ctx.fillText(fx.text, x, y + 1);
    } else if (fx.type === 'shatter') {
      // armour fragments flying off the defender
      const x0 = fx.side === 'a' ? W * 0.36 : W * 0.64, y0 = H * 0.5;
      ctx.globalAlpha = 1 - k;
      ctx.fillStyle = c.ink2;
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2 + i;
        const d = (this.still ? 0.5 : ease(k)) * H * (0.12 + (i % 3) * 0.05);
        const x = x0 + Math.cos(ang) * d, y = y0 + Math.sin(ang) * d + (this.still ? 0 : k * k * H * 0.1);
        const s = H * 0.018;
        ctx.beginPath();
        ctx.moveTo(x, y - s); ctx.lineTo(x + s, y + s); ctx.lineTo(x - s, y + s * 0.6);
        ctx.closePath();
        ctx.fill();
      }
    } else if (fx.type === 'bubble') {
      this.drawBubble(fx, k, W, H);
    }
    ctx.restore();
  }

  // A speech bubble in the speaker's top corner, its tail pointing at them.
  drawBubble(fx, k, W, H) {
    const ctx = this.ctx, c = this.colors;
    ctx.globalAlpha = k > 0.85 ? (1 - k) / 0.15 : Math.min(1, k / 0.06);
    const size = Math.max(12, Math.round(H * 0.036));
    ctx.font = `500 ${size}px ${c.body}`;
    const maxW = W * 0.34, pad = size * 0.7, lh = size * 1.3;
    const words = `“${fx.text}”`.split(' ');
    const lines = [];
    let cur = '';
    for (const word of words) {
      const next = cur ? `${cur} ${word}` : word;
      if (ctx.measureText(next).width > maxW - pad * 2 && cur) { lines.push(cur); cur = word; } else cur = next;
    }
    if (cur) lines.push(cur);
    if (lines.length > 4) { lines.length = 4; lines[3] = `${lines[3].replace(/\s+\S*$/, '')}…`; }
    const w = Math.min(maxW, Math.max(...lines.map((l) => ctx.measureText(l).width)) + pad * 2);
    const h = lines.length * lh + pad * 1.4;
    const left = fx.side === 'a';
    const x = left ? W * 0.03 : W * 0.97 - w;
    const y = H * 0.04;
    const tipX = left ? W * 0.36 : W * 0.64, tipY = H * 0.3;
    const baseX = Math.min(x + w - pad * 2, Math.max(x + pad * 2, tipX - (left ? 30 : -30)));
    ctx.fillStyle = c.paper;
    ctx.strokeStyle = left ? c.accent : c.ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 6);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath(); // the tail
    ctx.moveTo(baseX - size * 0.5, y + h - 1);
    ctx.lineTo(tipX, Math.min(tipY, y + h + size * 1.6));
    ctx.lineTo(baseX + size * 0.5, y + h - 1);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(baseX - size * 0.5, y + h);
    ctx.lineTo(tipX, Math.min(tipY, y + h + size * 1.6));
    ctx.lineTo(baseX + size * 0.5, y + h);
    ctx.stroke();
    ctx.fillStyle = c.ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    lines.forEach((l, i) => ctx.fillText(l, x + pad, y + pad * 0.7 + i * lh));
  }
}
