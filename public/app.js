// Commit Clash, client. State lives in the URL (?a=&b=&preset=) so a result can be shared.
import { Arena } from './game/arena.js';
import { simulate, seedFrom } from './game/battle.js';
import { createDuel, playRound, canSpecial } from './game/duel.js';
import { drawCard } from './game/card.js';
import { buildAutopsy } from './game/autopsy.js';
import { Sound } from './game/sound.js';
import { audioEngine } from './vendor/reporivals-audio-engine/index.js';

// Sound effects, music and voices (RepoRivals audio engine). On/off is remembered.
const sound = new Sound(audioEngine, (() => { try { return window.localStorage; } catch { return null; } })());
const spokenName = (input) => input.replace(/\.git$/, '').split('/').filter(Boolean).pop() || input;

const $ = (sel, root = document) => root.querySelector(sel);
const form = $('#match');
const inputA = $('#repo-a');
const inputB = $('#repo-b');
const help = $('#match-help');
const go = $('#go');
const result = $('#result');
const emptyState = $('#empty');

let config = null;
let last = null; // last compare response, so changing the judge re-scores without refetching
let arena = null;
let rematch = 0;        // which fight for this matchup; 0 is the first, Rematch counts up
let initialFight = 0;   // from ?fight= in a shared link
let lastFight = null;   // the finished fight's result, for the share card
let keyHandler = null;  // two-player keys, removed when the result is replaced

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (Math.round(n * 10) / 10).toFixed(1);
const fmt2 = (n) => n.toFixed(2);
const compact = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));
const repoPattern = /^\s*((https?:\/\/)?(www\.)?github\.com\/)?[A-Za-z0-9-]+\/[A-Za-z0-9._-]+(\.git)?(\/.*)?\s*$/;

const chevron = '<svg class="row__chev" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

function selectedPreset() {
  return form.querySelector('input[name="preset"]:checked')?.value || 'balanced';
}

function setBusy(busy) {
  go.setAttribute('aria-busy', String(busy));
  go.disabled = busy;
  go.textContent = busy ? 'Weighing in…' : 'Weigh them in';
  result.setAttribute('aria-busy', String(busy));
}

function validate() {
  let firstBad = null;
  for (const input of [inputA, inputB]) {
    const ok = repoPattern.test(input.value);
    input.setAttribute('aria-invalid', String(!ok));
    if (!ok && !firstBad) firstBad = input;
  }
  if (firstBad) {
    firstBad.setAttribute('aria-describedby', 'match-help');
    help.textContent = firstBad.value.trim()
      ? 'That doesn’t look like a GitHub repo. Write it as owner/repo, like expressjs/express.'
      : 'Both corners need a repo. Write it as owner/repo, like expressjs/express.';
    firstBad.focus();
    return false;
  }
  help.textContent = '';
  return true;
}

// ---------- rendering ----------

function clearArena() {
  arena?.destroy();
  arena = null;
  sound.stop();
  if (keyHandler) document.removeEventListener('keydown', keyHandler);
  keyHandler = null;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

function showLoading() {
  clearArena();
  result.replaceChildren($('#tpl-loading').content.cloneNode(true));
}

function showError(message, retry) {
  clearArena();
  result.innerHTML = `
    <div class="error" role="alert">
      <h2>The weigh-in stopped</h2>
      <p>${esc(message)}</p>
      <button type="button" class="link-btn" id="retry">Try again</button>
    </div>`;
  $('#retry').addEventListener('click', retry);
}

function sideHTML(side, data) {
  const r = data.repo;
  const meta = [r.language, `${compact(r.stars)} stars`, r.archived ? 'archived' : null].filter(Boolean).join(', ');
  return `
    <div class="side side--${side}">
      <p class="side__name"><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.owner)}/<wbr>${esc(r.name)}</a></p>
      ${r.description ? `<p class="side__desc">${esc(r.description)}</p>` : ''}
      <p class="side__meta">${esc(meta)}</p>
    </div>`;
}

// ---------- the fight ----------

function fighterNames(data) {
  const a = data.a.repo, b = data.b.repo;
  return a.name.toLowerCase() === b.name.toLowerCase() ? { a: a.fullName, b: b.fullName } : { a: a.name, b: b.name };
}

function hudSide(side, name, fighter) {
  return `
    <div class="hud__side hud__side--${side}">
      <p class="hud__name">${esc(name)}</p>
      <div class="hp" role="presentation"><span class="hp__fill" data-hp="${side}"></span></div>
      <p class="hud__nums"><span data-hpnum="${side}">${fighter.hp}</span> of ${fighter.hp} HP</p>
      <div class="meter" role="presentation"><span class="meter__fill" data-meter="${side}"></span></div>
      <p class="hud__meter-label">Special</p>
      <p class="hud__armor" data-armor="${side}"></p>
    </div>`;
}

function padHTML(side, name, keys) {
  const moves = [['strike', 'Strike'], ['guard', 'Guard'], ['special', 'Special']];
  return `
    <div class="pad pad--${side}" data-pad="${side}">
      <p class="pad__who">${esc(name)}</p>
      <div class="pad__moves">
        ${moves.map(([m, label], i) => `<button type="button" class="btn btn--quiet pad__btn" data-move="${m}" data-side="${side}" disabled>${label} <kbd>${keys[i]}</kbd></button>`).join('')}
      </div>
      <p class="pad__status" data-pad-status="${side}">Waiting for the bell</p>
    </div>`;
}

function fightHTML(data) {
  const names = fighterNames(data);
  return `
    <section class="fight" id="fight" aria-labelledby="fight-h">
      <div class="fight__head">
        <h2 id="fight-h">The fight</h2>
        <fieldset class="seg seg--small" data-mode>
          <legend class="visually-hidden">Fight mode</legend>
          <input type="radio" name="mode" id="m-watch" value="watch" checked><label for="m-watch">Watch</label>
          <input type="radio" name="mode" id="m-play" value="play"><label for="m-play">Two players</label>
        </fieldset>
        <p class="fight__round" data-round>Round 1</p>
      </div>
      <div class="hud">
        ${hudSide('a', names.a, data.a.fighter)}
        ${hudSide('b', names.b, data.b.fighter)}
      </div>
      <div class="stage">
        <canvas data-canvas aria-hidden="true"></canvas>
        <div class="stage__overlay" data-overlay>
          <p class="stage__result" data-overlay-text></p>
          <button type="button" class="btn btn--quiet btn--big" data-start>Start the fight</button>
        </div>
      </div>
      <p class="call" data-call aria-live="polite"></p>
      <p class="call__taunt" data-taunt aria-live="polite"></p>
      <div class="pads" data-pads hidden>
        ${padHTML('a', names.a, ['A', 'S', 'D'])}
        ${padHTML('b', names.b, ['J', 'K', 'L'])}
        <p class="pads__help">Each player picks in secret, by key or button. Guard stops any strike; a special needs a full meter and goes through a guard.</p>
      </div>
      <div class="fight__controls">
        <button type="button" class="btn btn--quiet" data-pause disabled>Pause</button>
        <button type="button" class="btn btn--quiet" data-speed aria-pressed="false">Double speed</button>
        <button type="button" class="btn btn--quiet" data-skip>Skip to the result</button>
        <button type="button" class="btn btn--quiet" data-rematch>Rematch</button>
        <button type="button" class="btn btn--quiet" data-full hidden>Full screen</button>
      </div>
      <div class="share">
        <button type="button" class="link-btn" data-copy>Copy a link to this fight</button>
        <button type="button" class="link-btn" data-card>Save the result as an image</button>
        <p class="share__status" data-share-status aria-live="polite"></p>
      </div>
      <section class="autopsy" data-autopsy hidden aria-labelledby="autopsy-h"></section>
      <details class="log">
        <summary>Full commentary</summary>
        <ol data-log></ol>
      </details>
    </section>`;
}

const PAD_KEYS = { a: { a: 'strike', s: 'guard', d: 'special' }, b: { j: 'strike', k: 'guard', l: 'special' } };

function startFight(data) {
  const root = $('#fight');
  const names = fighterNames(data);
  const ctx = {
    names,
    scores: { a: data.a.scores, b: data.b.scores },
    evidence: { a: data.a.evidence, b: data.b.evidence },
    findings: { a: data.a.findings || {}, b: data.b.findings || {} },
  };
  const pads = root.querySelector('[data-pads]');
  const speedBtn = root.querySelector('[data-speed]');
  const skipBtn = root.querySelector('[data-skip]');
  let mode = 'watch';
  let duel = null;
  let picks = { a: null, b: null };
  lastFight = null;

  const seed = () => seedFrom(`${data.a.repo.fullName}|${data.b.repo.fullName}|${mode === 'play' ? 'play|' : ''}${rematch}`);
  const padStatus = (side, text) => { root.querySelector(`[data-pad-status="${side}"]`).textContent = text; };
  const setPad = (side, enabled) => {
    root.querySelectorAll(`[data-pad="${side}"] [data-move]`).forEach((b) => {
      b.disabled = !enabled || (b.dataset.move === 'special' && !canSpecial(duel, side));
    });
  };

  const openPicks = () => {
    picks = { a: null, b: null };
    for (const s of ['a', 'b']) {
      setPad(s, true);
      padStatus(s, canSpecial(duel, s) ? 'Pick a move. Special is ready.' : 'Pick a move');
    }
  };

  const choose = (side, move) => {
    if (!duel || duel.over || picks[side]) return;
    const btn = root.querySelector(`[data-pad="${side}"] [data-move="${move}"]`);
    if (!btn || btn.disabled) return;
    picks[side] = move;
    setPad(side, false);
    padStatus(side, 'Locked in');
    if (picks.a && picks.b) {
      const events = playRound(duel, picks.a, picks.b);
      for (const s of ['a', 'b']) padStatus(s, duel.over ? 'The fight is over' : 'Watch the round');
      arena.push(events);
    }
  };

  const run = () => {
    const s = seed();
    root.querySelector('[data-autopsy]').hidden = true;
    if (mode === 'watch') {
      duel = null;
      arena.load(simulate(data.a.fighter, data.b.fighter, { seed: s }), ctx, s);
    } else {
      duel = createDuel(data.a.fighter, data.b.fighter, s);
      arena.loadLive(duel, ctx, s, openPicks);
      for (const side of ['a', 'b']) { setPad(side, false); padStatus(side, 'Waiting for the bell'); }
    }
    pads.hidden = mode !== 'play';
    skipBtn.hidden = mode === 'play';
    speedBtn.hidden = mode === 'play';
  };

  arena = new Arena(root, {
    onEvent: (e, line, opts) => sound.fightEvent(e, line, names, opts),
    onPlayState: (running) => (running ? sound.resumed() : sound.paused()),
    onEnd: (sim) => {
      lastFight = { winner: sim.winner, method: sim.method, turns: sim.events.at(-1).turn };
      renderAutopsy(root.querySelector('[data-autopsy]'), buildAutopsy(sim, arena.lines, arena.narrCtx), names, lastFight.turns);
    },
  });
  run();

  root.querySelector('[data-mode]').addEventListener('change', (e) => {
    mode = e.target.value;
    rematch = 0;
    lastFight = null;
    writeURL(inputA.value.trim(), inputB.value.trim(), selectedPreset());
    run();
  });
  root.querySelector('[data-rematch]').addEventListener('click', () => {
    rematch++;
    lastFight = null;
    writeURL(inputA.value.trim(), inputB.value.trim(), selectedPreset());
    run();
    arena.play();
  });
  pads.addEventListener('click', (e) => {
    const b = e.target.closest('[data-move]');
    if (b) choose(b.dataset.side, b.dataset.move);
  });
  keyHandler = (e) => {
    if (mode !== 'play' || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select')) return;
    const k = e.key.toLowerCase();
    for (const side of ['a', 'b']) {
      if (PAD_KEYS[side][k]) { e.preventDefault(); void sound.unlock(); choose(side, PAD_KEYS[side][k]); }
    }
  };
  document.addEventListener('keydown', keyHandler);

  // Big screen: full screen on the fight alone (stands in for a headset or TV app).
  // Where the browser refuses real full screen (iPhone Safari, some embedded or
  // managed browsers), the fight fills the window instead.
  const full = root.querySelector('[data-full]');
  const syncFull = () => {
    const on = Boolean(document.fullscreenElement) || root.classList.contains('is-theatre');
    full.textContent = on ? 'Leave full screen' : 'Full screen';
  };
  const leaveTheatre = () => { root.classList.remove('is-theatre'); syncFull(); };
  full.hidden = false;
  full.addEventListener('click', async () => {
    if (document.fullscreenElement) return document.exitFullscreen().catch(() => {});
    if (root.classList.contains('is-theatre')) return leaveTheatre();
    try {
      if (!document.fullscreenEnabled) throw new Error('unsupported');
      await root.requestFullscreen();
    } catch {
      root.classList.add('is-theatre');
      syncFull();
    }
  });
  root.addEventListener('fullscreenchange', syncFull);
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && root.classList.contains('is-theatre')) leaveTheatre(); });

  // Sharing
  const status = root.querySelector('[data-share-status]');
  root.querySelector('[data-copy]').addEventListener('click', async () => {
    const url = location.href;
    try {
      await navigator.clipboard.writeText(url);
      status.textContent = mode === 'play' ? 'Link copied. It opens these two repos; two-player fights are not saved.' : 'Link copied. It replays this exact fight.';
    } catch {
      status.textContent = `Copy this link: ${url}`;
    }
  });
  root.querySelector('[data-card]').addEventListener('click', async () => {
    const preset = selectedPreset();
    const t = data.totals[preset];
    const scoreWinner = t.a === t.b ? 'draw' : t.a > t.b ? 'a' : 'b';
    const headline = lastFight
      ? (lastFight.winner === 'draw' ? 'A draw' : `${names[lastFight.winner]} wins ${lastFight.method === 'ko' ? `by KO in round ${lastFight.turns}` : 'on points'}`)
      : (scoreWinner === 'draw' ? 'Dead even' : `${names[scoreWinner]} takes the weigh-in`);
    try {
      const blob = await drawCard({
        repos: { a: data.a, b: data.b }, params: config.params, totals: t, judge: config.presets[preset].label,
        headline, winner: lastFight ? lastFight.winner : scoreWinner,
      });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `commit-clash-${data.a.repo.name}-vs-${data.b.repo.name}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      status.textContent = lastFight ? 'Image saved.' : 'Image saved with the weigh-in result. Finish a fight to put its result on the card.';
    } catch {
      status.textContent = 'The image could not be made in this browser.';
    }
  });
}

// ---------- the autopsy ----------

function renderAutopsy(el, a, names, turns) {
  if (!el) return;
  if (!a.loser) { el.hidden = true; return; }
  const loser = names[a.loser], winner = names[a.winner];
  const how = a.method === 'ko' ? `was knocked out in round ${turns}` : 'lost on points';
  const rows = a.damage.map((d) => `<tr><th scope="row">${esc(d.label)}</th><td class="num">${d.hp}</td><td class="num">${d.hits}</td></tr>`).join('');
  const broken = a.broken.length
    ? `<h4>Armour broken</h4><ul class="autopsy__broken">${a.broken.map((b) => `<li><strong>${esc(b.kind[0].toUpperCase() + b.kind.slice(1))}:</strong> ${esc(b.text)}</li>`).join('')}</ul>`
    : '';
  const diff = a.fixes.map((f) => `<span class="diff__del">- ${esc(f.text)}  (${f.hp} HP)</span>\n<span class="diff__add">+ ${esc(f.advice)}</span>`).join('\n');
  el.innerHTML = `
    <h3 id="autopsy-h">Autopsy: why ${esc(loser)} lost</h3>
    <p class="autopsy__lead">${esc(loser)} ${how} by ${esc(winner)}. This is where the damage got in, and what to fix before the rematch.</p>
    <div class="autopsy__grid">
      <div>
        <h4>Damage taken, by weak spot</h4>
        <table class="autopsy__table">
          <thead><tr><th scope="col">Weak spot</th><th scope="col">HP lost</th><th scope="col">Hits</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        ${broken}
      </div>
      <div>
        <h4>Fix list</h4>
        ${a.fixes.length ? `<pre class="diff">${diff}</pre>` : '<p>No single weak spot stood out: every blow landed clean.</p>'}
      </div>
    </div>`;
  el.hidden = false;
}

function showResult(data) {
  clearArena();
  rematch = initialFight;
  initialFight = 0;
  result.innerHTML = `${fightHTML(data)}<div class="scores" id="scores"></div>`;
  renderScores(data);
  startFight(data);
}


function renderScores(data) {
  const preset = selectedPreset();
  const weights = config.presets[preset].weights;
  const t = data.totals[preset];
  const winner = t.a === t.b ? 'draw' : t.a > t.b ? 'a' : 'b';
  const nameA = data.a.repo.name;
  const nameB = data.b.repo.name;
  const line = winner === 'draw'
    ? 'Dead even on the scales'
    : `${winner === 'a' ? nameA : nameB} takes the weigh-in`;

  const rows = config.params.map(({ key, label }) => {
    const va = data.a.scores[key];
    const vb = data.b.scores[key];
    const ev = (list) => `<ul>${list.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>`;
    return `
      <details class="row">
        <summary>
          <span class="row__val row__val--a${va > vb ? ' is-lead' : ''}">${fmt(va)}</span>
          <span class="track track--a"><span class="fill fill--a" style="--v:${va / 10}"></span></span>
          <span class="row__label"><span class="row__name">${esc(label)}${chevron}</span><span class="row__weight">${weights[key] ? `${Math.round(weights[key] * 100)}% of the total` : 'Not counted by this judge'}</span></span>
          <span class="track track--b"><span class="fill fill--b" style="--v:${vb / 10}"></span></span>
          <span class="row__val row__val--b${vb > va ? ' is-lead' : ''}">${fmt(vb)}</span>
        </summary>
        <div class="row__evidence">${ev(data.a.evidence[key])}${ev(data.b.evidence[key])}</div>
      </details>`;
  }).join('');

  const statRows = (f) => config.params
    .filter(({ stat }) => stat) // community is scored but never fights
    .map(({ stat, statLabel }) => `<dt>${esc(statLabel)}</dt><dd>${f[stat]}</dd>`).join('');

  $("#scores").innerHTML = `
    <div class="verdict" data-winner="${winner}">
      ${sideHTML('a', data.a)}
      <div class="totals">
        <p class="totals__nums"><span class="totals__a">${fmt2(t.a)}</span><span class="totals__sep">to</span><span>${fmt2(t.b)}</span></p>
        <p class="totals__label">Weighted score out of 10, judged as ${esc(config.presets[preset].label.toLowerCase())}</p>
      </div>
      ${sideHTML('b', data.b)}
      <h2 class="verdict__line">${esc(line)}</h2>
    </div>

    <div class="tape" role="group" aria-label="Scores by parameter, out of 10">
      <div class="tape__head"><span>${esc(data.a.repo.fullName)}</span><span>Open a row for the evidence</span><span>${esc(data.b.repo.fullName)}</span></div>
      ${rows}
    </div>

    <section class="fighters" aria-labelledby="fighters-h">
      <h2 id="fighters-h">Fighter stats</h2>
      <div class="fighter fighter--a"><h3>${esc(data.a.repo.fullName)}</h3><dl>${statRows(data.a.fighter)}</dl></div>
      <div class="fighter fighter--b"><h3>${esc(data.b.repo.fullName)}</h3><dl>${statRows(data.b.fighter)}</dl></div>
      <p class="fighters__note">These stats drive the fight. HP runs 110 to 200; every other stat is its score times ten.</p>
    </section>`;
}

// ---------- flow ----------

function writeURL(a, b, preset) {
  const u = new URL(location.href);
  u.searchParams.set('a', a);
  u.searchParams.set('b', b);
  u.searchParams.set('preset', preset);
  if (rematch > 0) u.searchParams.set('fight', String(rematch));
  else u.searchParams.delete('fight');
  history.replaceState(null, '', u);
}

async function compare() {
  if (!validate()) return;
  const a = inputA.value.trim();
  const b = inputB.value.trim();
  const preset = selectedPreset();
  rematch = initialFight; // a new comparison starts at fight 0, unless a shared link named one
  writeURL(a, b, preset);
  setBusy(true);
  sound.scanStart(spokenName(a), spokenName(b));
  const slow = setTimeout(showLoading, 150); // no skeleton flash for cached answers
  try {
    const res = await fetch(`/api/compare?${new URLSearchParams({ a, b, preset })}`);
    const body = await res.json().catch(() => ({ error: 'The server sent something unreadable.' }));
    if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
    last = body;
    sound.scanDone();
    showResult(body);
  } catch (err) {
    last = null;
    showError(err.message === 'Failed to fetch' ? 'Could not reach the Commit Clash server. Is it still running?' : err.message, compare);
  } finally {
    clearTimeout(slow);
    setBusy(false);
  }
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  compare();
});

$('#presets').addEventListener('change', () => {
  if (!last) return;
  writeURL(inputA.value.trim(), inputB.value.trim(), selectedPreset());
  renderScores(last);
});

emptyState.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-a]');
  if (!btn) return;
  inputA.value = btn.dataset.a;
  inputB.value = btn.dataset.b;
  compare();
});

for (const input of [inputA, inputB]) {
  input.addEventListener('input', () => {
    if (input.getAttribute('aria-invalid') === 'true' && repoPattern.test(input.value)) {
      input.setAttribute('aria-invalid', 'false');
      help.textContent = '';
    }
  });
}

// ---------- sound wiring ----------

const soundToggle = $('#sound-toggle');
const showSoundState = () => {
  soundToggle.setAttribute('aria-pressed', String(sound.enabled));
  soundToggle.textContent = sound.enabled ? 'Sound on' : 'Sound off';
};
showSoundState();
soundToggle.addEventListener('click', () => {
  sound.setEnabled(!sound.enabled);
  showSoundState();
});

// Any button press is a user gesture: unlock audio there, with a soft click.
// Capture phase, so the audio is ready before the button's own handler runs.
document.addEventListener('click', (e) => {
  const control = e.target.closest('button, input[type="radio"]');
  if (!control || control === soundToggle || control.disabled) return;
  void sound.unlock();
  if (!control.matches('[data-start], #go, [data-move]')) sound.click();
}, true);

async function init() {
  config = await fetch('/api/config').then((r) => r.json());
  const q = new URLSearchParams(location.search);
  const preset = q.get('preset');
  if (preset && config.presets[preset]) form.querySelector(`input[value="${preset}"]`).checked = true;
  const fight = Number.parseInt(q.get('fight') || '0', 10);
  if (Number.isFinite(fight) && fight > 0 && fight < 10000) initialFight = fight;
  if (q.get('a') && q.get('b')) {
    inputA.value = q.get('a');
    inputB.value = q.get('b');
    compare();
  }
}

init().catch(() => showError('Could not reach the Commit Clash server. Is it still running?', () => location.reload()));
