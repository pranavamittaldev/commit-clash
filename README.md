# Commit Clash

Put two GitHub repos in the ring. Each one is scored on seven parameters from real GitHub data. The scores become fighter stats, and the two repos fight as original anime-style characters.

## Run it

```
npm install
npm start          # http://localhost:3000
npm test
```

Or double-click `run.cmd`. GitHub access uses `GITHUB_TOKEN` if it's set, otherwise your `gh auth` login, otherwise anonymous access (60 requests an hour, about 3 comparisons).

## How a repo is scored

About 8 GitHub API calls per repo, plus 20 source files sampled across the codebase (downloading those doesn't count against the rate limit). No code is cloned or run. Results are cached in `.cache/` for 6 hours; add `&fresh=1` to an API call to skip the cache.

| Parameter | Weight (balanced) | Fighter stat | Measured by |
|---|---|---|---|
| Code quality | 25% | Attack | branches per function (complexity), copy-pasted 5-line blocks, function length, lines over 120 chars |
| Testing | 20% | Defense | test files ÷ source files, GitHub Actions workflows |
| Architecture | 15% | Speed | share of files loose in the root, files over 40 KB, most files in one folder |
| Security | 15% | Guard | regex secret scan (AWS, GitHub, Slack, Google, Stripe, private keys, hard-coded credentials), committed `.env` and key files, lockfile, Dependabot or Renovate, SECURITY.md |
| Documentation | 10% | Special | README words, setup section, code examples, LICENSE, CONTRIBUTING, CHANGELOG, docs folder, comment share |
| Maintainability | 10% | HP | days since last push, commits in 90 days, contributors, releases, share of issues closed |
| Dependencies | 5% | Stamina | dependency count from the manifest, lockfile, license |

There are three weight presets: Balanced, Picking a library and Hackathon judge. All thresholds are fixed bands, listed in `server/scoring.js`.

**Dropped as too heavy for this project:** SonarCloud and CodeQL, real test coverage, benchmarks and outdated-version checks. All of them need the code cloned, built or run.

## API

- `GET /api/compare?a=owner/repo&b=owner/repo&preset=balanced`
- `GET /api/analyze?repo=owner/repo`
- `GET /api/config`: parameters and presets

## Build batches

1. **Done:** analyzer, scoring engine, API and the compare page (tale of the tape, fighter stats).
2. Fight arena: two procedurally drawn anime fighters, a battle driven by the stats, and commentary that quotes the evidence.
3. Real-time multiplayer rooms, phones as controllers (QR join, touch pad, tilt where the browser allows it), big-screen spectator mode (in place of Vision Pro), a share card, and an OSV vulnerability lookup.
