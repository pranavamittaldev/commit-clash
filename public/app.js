// Commit Clash, client. State lives in the URL (?a=&b=&preset=) so a result can be shared.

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

function showLoading() {
  result.replaceChildren($('#tpl-loading').content.cloneNode(true));
}

function showError(message, retry) {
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

function render(data) {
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
          <span class="row__label"><span class="row__name">${esc(label)}${chevron}</span><span class="row__weight">${Math.round(weights[key] * 100)}% of the total</span></span>
          <span class="track track--b"><span class="fill fill--b" style="--v:${vb / 10}"></span></span>
          <span class="row__val row__val--b${vb > va ? ' is-lead' : ''}">${fmt(vb)}</span>
        </summary>
        <div class="row__evidence">${ev(data.a.evidence[key])}${ev(data.b.evidence[key])}</div>
      </details>`;
  }).join('');

  const statRows = (f) => config.params
    .map(({ stat, statLabel }) => `<dt>${esc(statLabel)}</dt><dd>${f[stat]}</dd>`).join('');

  result.innerHTML = `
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
  history.replaceState(null, '', u);
}

async function compare() {
  if (!validate()) return;
  const a = inputA.value.trim();
  const b = inputB.value.trim();
  const preset = selectedPreset();
  writeURL(a, b, preset);
  setBusy(true);
  const slow = setTimeout(showLoading, 150); // no skeleton flash for cached answers
  try {
    const res = await fetch(`/api/compare?${new URLSearchParams({ a, b, preset })}`);
    const body = await res.json().catch(() => ({ error: 'The server sent something unreadable.' }));
    if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
    last = body;
    render(body);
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
  render(last);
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

async function init() {
  config = await fetch('/api/config').then((r) => r.json());
  const q = new URLSearchParams(location.search);
  const preset = q.get('preset');
  if (preset && config.presets[preset]) form.querySelector(`input[value="${preset}"]`).checked = true;
  if (q.get('a') && q.get('b')) {
    inputA.value = q.get('a');
    inputB.value = q.get('b');
    compare();
  }
}

init().catch(() => showError('Could not reach the Commit Clash server. Is it still running?', () => location.reload()));
