import express from 'express';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeRepo } from './analyze.js';
import { PARAMS, WEIGHT_PRESETS, weightedTotal } from './scoring.js';
import { getToken } from './github.js';

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

app.use(express.static(join(root, 'public')));

const sendError = (res, err) => {
  const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? 'Something broke while analysing. Try again.' : err.message });
};

app.get('/api/config', (_req, res) => {
  res.json({ params: PARAMS, presets: WEIGHT_PRESETS, authenticated: Boolean(getToken()) });
});

app.get('/api/analyze', async (req, res) => {
  try {
    res.json(await analyzeRepo(String(req.query.repo || ''), { fresh: req.query.fresh === '1' }));
  } catch (err) {
    sendError(res, err);
  }
});

app.get('/api/compare', async (req, res) => {
  const preset = WEIGHT_PRESETS[req.query.preset] ? String(req.query.preset) : 'balanced';
  const fresh = req.query.fresh === '1';
  try {
    const [a, b] = await Promise.all([
      analyzeRepo(String(req.query.a || ''), { fresh }),
      analyzeRepo(String(req.query.b || ''), { fresh }),
    ]);
    const totals = {};
    for (const [name, p] of Object.entries(WEIGHT_PRESETS)) {
      totals[name] = { a: weightedTotal(a.scores, p.weights), b: weightedTotal(b.scores, p.weights) };
    }
    const t = totals[preset];
    const winner = t.a === t.b ? 'draw' : t.a > t.b ? 'a' : 'b';
    res.json({ preset, totals, winner, a, b });
  } catch (err) {
    sendError(res, err);
  }
});

app.listen(PORT, () => {
  console.log(`Commit Clash on http://localhost:${PORT}  (GitHub ${getToken() ? 'authenticated' : 'anonymous: 60 requests/hour'})`);
});
