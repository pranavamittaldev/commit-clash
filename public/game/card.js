// Draws a 1200x630 result card (the size social sites preview) and returns it as a PNG blob.

const W = 1200, H = 630;

function tokens() {
  const css = getComputedStyle(document.documentElement);
  const v = (n) => css.getPropertyValue(n).trim();
  return {
    paper: v('--color-paper'), paper2: v('--color-paper-2'), paper3: v('--color-paper-3'), ink: v('--color-ink'), ink2: v('--color-ink-2'),
    muted: v('--color-muted'), rule: v('--color-rule'), accent: v('--color-accent'), accentDeep: v('--color-accent-deep'),
    display: v('--font-display'), body: v('--font-body'),
  };
}

function fit(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1);
  return `${t}…`;
}

/**
 * @param {object} o
 * @param {{a: object, b: object}} o.repos     analyze results (repo, scores)
 * @param {object[]} o.params                  PARAMS from /api/config
 * @param {{a:number,b:number}} o.totals       weighted totals for the chosen judge
 * @param {string} o.judge                     judge label, e.g. "Balanced"
 * @param {string} o.headline                  the result line
 * @param {'a'|'b'|'draw'} o.winner
 */
export async function drawCard(o) {
  const c = tokens();
  await document.fonts?.load(`400 40px ${c.display}`).catch(() => {});
  await document.fonts?.load(`700 40px ${c.body}`).catch(() => {});
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = c.paper;
  ctx.fillRect(0, 0, W, H);

  // the winner's edge gets the dot screen, fading inward
  if (o.winner !== 'draw') {
    const left = o.winner === 'a';
    ctx.fillStyle = c.accent;
    for (let x = 0; x < 64; x += 12) {
      const r = 3 * (1 - x / 64);
      for (let y = 6; y < H; y += 12) {
        ctx.beginPath();
        ctx.arc(left ? x + 6 : W - x - 6, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const PAD = 96;
  ctx.textBaseline = 'alphabetic';

  // wordmark and judge
  ctx.fillStyle = c.ink;
  ctx.font = `400 30px ${c.display}`;
  ctx.textAlign = 'left';
  ctx.fillText('Commit Clash', PAD, 70);
  ctx.font = `500 20px ${c.body}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = c.ink2;
  ctx.fillText(`Judged as ${o.judge.toLowerCase()}, scores out of 10`, W - PAD, 70);
  ctx.fillStyle = c.ink;
  ctx.fillRect(PAD, 92, W - PAD * 2, 3);

  // names and totals
  ctx.font = `700 30px ${c.body}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = c.accentDeep;
  ctx.fillText(fit(ctx, o.repos.a.repo.fullName, 380), PAD, 145);
  ctx.textAlign = 'right';
  ctx.fillStyle = c.ink;
  ctx.fillText(fit(ctx, o.repos.b.repo.fullName, 380), W - PAD, 145);

  ctx.font = `700 64px ${c.body}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = c.accentDeep;
  ctx.fillText(o.totals.a.toFixed(2), PAD, 215);
  ctx.textAlign = 'right';
  ctx.fillStyle = c.ink;
  ctx.fillText(o.totals.b.toFixed(2), W - PAD, 215);

  // headline: shrink to fit between the two totals before ever truncating
  ctx.textAlign = 'center';
  ctx.fillStyle = c.ink;
  const room = W - PAD * 2 - 400;
  let size = 40;
  do {
    ctx.font = `400 ${size}px ${c.display}`;
  } while (ctx.measureText(o.headline).width > room && --size > 22);
  ctx.fillText(fit(ctx, o.headline, room), W / 2, 200);

  // the tale of the tape
  const top = 250, rowH = 42, labelW = 220, valW = 56;
  const barW = (W - PAD * 2 - labelW - valW * 2) / 2;
  o.params.forEach(({ key, label }, i) => {
    const y = top + i * rowH;
    const va = o.repos.a.scores[key], vb = o.repos.b.scores[key];
    ctx.fillStyle = c.rule;
    ctx.fillRect(PAD, y + rowH - 1, W - PAD * 2, 1);
    ctx.font = `${va > vb ? 700 : 500} 22px ${c.body}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = va > vb ? c.accentDeep : c.ink2;
    ctx.fillText(va.toFixed(1), PAD, y + 29);
    ctx.font = `${vb > va ? 700 : 500} 22px ${c.body}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = vb > va ? c.ink : c.ink2;
    ctx.fillText(vb.toFixed(1), W - PAD, y + 29);
    const ax = PAD + valW, bx = W - PAD - valW - barW;
    ctx.fillStyle = c.paper3;
    ctx.fillRect(ax, y + 13, barW, 16);
    ctx.fillRect(bx, y + 13, barW, 16);
    ctx.fillStyle = c.accent;
    ctx.fillRect(ax + barW * (1 - va / 10), y + 13, barW * (va / 10), 16);
    ctx.fillStyle = c.ink;
    ctx.fillRect(bx, y + 13, barW * (vb / 10), 16);
    ctx.font = `700 20px ${c.body}`;
    ctx.textAlign = 'center';
    ctx.fillText(label, W / 2, y + 28);
  });

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}
