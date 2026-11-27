// PLACEHOLDER FIGHTERS.
// The arena only ever calls drawFighter(ctx, opts) with one of the pose names
// below. To put real characters in, replace this file (sprites, SVG, rigged
// art, anything) and keep that one function and the pose names.
//
// Pose names: idle, windup, strike, hit, block, dodge, charge, ko, win
//
// Angles are radians measured from straight down; positive swings toward the
// opponent (pi/2 is straight ahead, pi is straight up). dx is a share of the
// gap between the fighters (positive is toward the opponent).

export const POSES = {
  idle:   { lean: 0.06, front: 2.0, back: 1.55, reach: 0.8, legF: 0.35, legB: -0.3, crouch: 0, dx: 0, down: 0 },
  windup: { lean: -0.18, front: -0.6, back: 1.2, reach: 0.85, legF: 0.45, legB: -0.38, crouch: 0.04, dx: -0.04, down: 0 },
  strike: { lean: 0.32, front: 1.58, back: 0.55, reach: 1.2, legF: 0.65, legB: -0.55, crouch: 0.03, dx: 0.6, down: 0 },
  hit:    { lean: -0.42, front: 0.5, back: 0.9, reach: 0.8, legF: 0.15, legB: -0.45, crouch: 0, dx: -0.1, down: 0 },
  block:  { lean: -0.06, front: 2.75, back: 2.5, reach: 0.62, legF: 0.42, legB: -0.42, crouch: 0.07, dx: -0.04, down: 0 },
  dodge:  { lean: -0.6, front: 1.0, back: 0.4, reach: 0.8, legF: 0.12, legB: -0.62, crouch: 0.12, dx: -0.16, down: 0 },
  charge: { lean: 0, front: 2.95, back: 2.95, reach: 0.95, legF: 0.48, legB: -0.48, crouch: 0.06, dx: 0, down: 0 },
  ko:     { lean: -1.5, front: 0.2, back: -0.4, reach: 0.8, legF: 1.4, legB: 1.25, crouch: 0, dx: -0.12, down: 1 },
  win:    { lean: 0.04, front: 2.55, back: 1.3, reach: 0.95, legF: 0.35, legB: -0.3, crouch: 0, dx: 0, down: 0 },
};

export function blendPose(from, to, t) {
  const a = POSES[from] || POSES.idle;
  const b = POSES[to] || POSES.idle;
  const out = {};
  for (const k of Object.keys(a)) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}

function limb(ctx, x1, y1, x2, y2, width, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} o
 * @param {number} o.x        resting centre x
 * @param {number} o.ground   floor y
 * @param {number} o.size     figure height in px
 * @param {number} o.gap      distance to the opponent in px (scales dx)
 * @param {1|-1}  o.facing    1 faces right, -1 faces left
 * @param {object} o.pose     a pose object (POSES[name] or blendPose(...))
 * @param {object} o.colors   { ink, ink2, paper, corner }
 * @param {number} o.time     seconds, for idle motion
 * @param {boolean} o.still   reduced motion: no idle bob or flapping
 * @param {number} [o.glow]   0..1 special charge aura
 */
export function drawFighter(ctx, o) {
  const { size: H, facing: f, pose: p, colors: c } = o;
  const bob = o.still ? 0 : Math.sin(o.time * 3.2) * H * 0.008 * (1 - p.down);
  const L = H * 0.42, T = H * 0.33, A = H * 0.3, R = H * 0.085;
  const w = Math.max(2, H * 0.05);
  const hx = o.x + p.dx * o.gap * f;
  const hy = o.ground - L * (1 - p.down * 0.88) + p.crouch * H + bob;
  const dir = (a, len) => [Math.sin(a) * f * len, Math.cos(a) * len];

  // shadow
  ctx.save();
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = c.ink;
  ctx.beginPath();
  ctx.ellipse(hx, o.ground + w * 0.6, H * (0.2 + p.down * 0.2), H * 0.025, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (o.glow > 0) {
    ctx.save();
    ctx.globalAlpha = 0.35 * o.glow;
    ctx.strokeStyle = c.corner;
    ctx.lineWidth = w;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.ellipse(hx, hy - T * 0.4, H * (0.28 + i * 0.07) * (0.8 + o.glow * 0.2), H * (0.48 + i * 0.07), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // torso and head positions
  const [tx, ty] = [Math.sin(p.lean) * f * T, -Math.cos(p.lean) * T];
  const sx = hx + tx, sy = hy + ty;
  const nx = Math.sin(p.lean) * f, ny = -Math.cos(p.lean);
  const headX = sx + nx * (R + w * 0.6), headY = sy + ny * (R + w * 0.6);

  // back limbs (behind the body)
  const [bax, bay] = dir(p.back, A * 0.9);
  limb(ctx, sx, sy, sx + bax, sy + bay, w, c.ink2);
  const [blx, bly] = dir(p.legB, L);
  limb(ctx, hx, hy, hx + blx, hy + bly, w * 1.1, c.ink2);

  // torso: ink outline, corner-coloured gi
  limb(ctx, hx, hy, sx, sy, w * 2.4, c.ink);
  limb(ctx, hx, hy, sx, sy, w * 1.6, c.corner);

  // front leg
  const [flx, fly] = dir(p.legF, L);
  limb(ctx, hx, hy, hx + flx, hy + fly, w * 1.1, c.ink);

  // head
  ctx.fillStyle = c.paper;
  ctx.strokeStyle = c.ink;
  ctx.lineWidth = w * 0.7;
  ctx.beginPath();
  ctx.arc(headX, headY, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // spiky hair, swept back
  ctx.fillStyle = c.ink;
  ctx.beginPath();
  const spikes = 6; // from the top-front of the head round to the back
  for (let i = 0; i <= spikes; i++) {
    const a = -0.3 * Math.PI - (i / spikes) * 0.8 * Math.PI;
    const r = i % 2 ? R * 1.85 : R * 1.02;
    const ax = headX + Math.cos(a) * r * f;
    const ay = headY + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(ax, ay); else ctx.lineTo(ax, ay);
  }
  ctx.closePath();
  ctx.fill();

  // headband with tails that flutter
  ctx.strokeStyle = c.corner;
  ctx.lineWidth = w * 0.6;
  ctx.beginPath();
  ctx.arc(headX, headY, R * 0.98, Math.PI * 1.05, Math.PI * 1.95);
  ctx.stroke();
  const flap = o.still ? 0 : Math.sin(o.time * 7) * R * 0.25;
  const kx = headX - f * R, ky = headY - R * 0.2;
  limb(ctx, kx, ky, kx - f * R * 1.4, ky + R * 0.3 + flap, w * 0.45, c.corner);
  limb(ctx, kx, ky, kx - f * R * 1.1, ky + R * 0.8 - flap, w * 0.45, c.corner);

  // eye
  if (p.down < 0.5) limb(ctx, headX + f * R * 0.35, headY - R * 0.05, headX + f * R * 0.65, headY - R * 0.12, w * 0.35, c.ink);

  // front arm and fist
  const [fax, fay] = dir(p.front, A * p.reach);
  limb(ctx, sx, sy, sx + fax, sy + fay, w, c.ink);
  ctx.fillStyle = c.ink;
  ctx.beginPath();
  ctx.arc(sx + fax, sy + fay, w * 0.95, 0, Math.PI * 2);
  ctx.fill();

  // breakable armour, cracked by the hits it has taken
  for (const piece of o.armor || []) {
    if (piece.broken) continue;
    drawArmorPiece(ctx, piece, { headX, headY, R, w, f, fistX: sx + fax, fistY: sy + fay, sx, sy, bax, bay, c, down: p.down });
  }

  // where a punch from this fighter lands (used for hit sparks)
  return { fistX: sx + fax, fistY: sy + fay, chestX: (hx + sx) / 2, chestY: (hy + sy) / 2 };
}

// Jagged crack lines across a piece: one per hit it has absorbed.
function cracks(ctx, n, x, y, wd, ht, colour, lw) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = lw;
  for (let i = 0; i < n; i++) {
    const cx = x + wd * (0.3 + 0.4 * ((i * 37) % 10) / 10);
    ctx.beginPath();
    ctx.moveTo(cx, y);
    for (let k = 1; k <= 4; k++) ctx.lineTo(cx + (k % 2 ? 1 : -1) * wd * 0.12, y + (ht * k) / 4);
    ctx.stroke();
  }
}

/**
 * @param piece { kind: 'shield'|'helmet'|'gauntlets'|'mask', cracks, max, broken }
 */
function drawArmorPiece(ctx, piece, g) {
  const { headX, headY, R, w, f, c } = g;
  const metal = c.metal || c.ink2;
  ctx.save();
  ctx.fillStyle = metal;
  ctx.strokeStyle = c.ink;
  ctx.lineWidth = Math.max(1.5, w * 0.35);
  if (piece.kind === 'helmet') {
    ctx.beginPath();
    ctx.arc(headX, headY - R * 0.05, R * 1.18, Math.PI * 1.02, Math.PI * 1.98);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    cracks(ctx, piece.cracks, headX - R, headY - R * 1.2, R * 2, R * 1.1, c.paper, Math.max(1.5, w * 0.3));
  } else if (piece.kind === 'mask') {
    const mx = headX + f * R * 0.05 - R * 0.75, my = headY + R * 0.1;
    ctx.beginPath();
    ctx.roundRect(mx, my, R * 1.5, R * 0.6, R * 0.2);
    ctx.fill();
    ctx.stroke();
    cracks(ctx, piece.cracks, mx, my, R * 1.5, R * 0.6, c.paper, Math.max(1, w * 0.25));
  } else if (piece.kind === 'gauntlets') {
    for (const [x, y] of [[g.fistX, g.fistY], [g.sx + g.bax, g.sy + g.bay]]) {
      ctx.beginPath();
      ctx.arc(x, y, w * 1.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      cracks(ctx, piece.cracks, x - w * 1.2, y - w * 1.2, w * 2.4, w * 2.4, c.paper, Math.max(1, w * 0.25));
    }
  } else if (piece.kind === 'shield') {
    // held on the front forearm, between the fighter and the opponent
    const sw = R * 1.6, sh = R * 2.6;
    const x = g.sx + f * R * 1.1 - sw / 2, y = g.sy - R * 0.3;
    if (g.down > 0.5) { ctx.restore(); return; }
    ctx.beginPath();
    ctx.roundRect(x, y, sw, sh, [R * 0.3, R * 0.3, R * 0.9, R * 0.9]);
    ctx.fill();
    ctx.stroke();
    cracks(ctx, piece.cracks, x, y + sh * 0.05, sw, sh * 0.9, c.paper, Math.max(1.5, w * 0.3));
  }
  ctx.restore();
}
