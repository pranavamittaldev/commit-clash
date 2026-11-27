# Commit Clash

Put two GitHub repos in the ring. Each one is scored on eight parameters from real GitHub data. Seven of the scores become fighter stats, and the two repos fight. (The fighters are placeholder stick figures for now; original anime characters come later.)

## Preview

| The fight | The knockout |
|---|---|
| ![Flask's special lands; a Messy code tag pops over Express and both fighters trade insults](docs/screenshots/fight.jpg) | ![Express knocks Flask out in round 12](docs/screenshots/ko.jpg) |
| **Two players on one keyboard** | **The scores, with evidence** |
| ![Player one has locked in a move; player two is still choosing](docs/screenshots/two-players.jpg) | ![Mirrored score bars with the evidence for code quality opened](docs/screenshots/tape.png) |

The share card you can save as an image:

![A 1200 by 630 result card: express 9.05 against flask 8.76, express wins by KO in round 12](docs/screenshots/card.png)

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
| Code quality | 25% | Attack | branches per function (complexity), copy-pasted 5-line blocks, function length, lines over 120 chars, TODO/FIXME/HACK markers per 1,000 lines, files mixing tabs and spaces (not for Go) |
| Testing | 20% | Defense | test files ÷ source files, GitHub Actions workflows, pass rate of the last 20 CI runs, unit, integration and end-to-end tests |
| Architecture | 15% | Speed | share of files loose in the root (not counted for Go), files over 40 KB, most files in one folder |
| Security | 15% | Guard | regex secret scan (AWS, GitHub, Slack, Google, Stripe, private keys, hard-coded credentials), committed `.env` and key files, lockfile, Dependabot or Renovate, SECURITY.md |
| Documentation | 10% | Special | README words, setup section, code examples, LICENSE, CONTRIBUTING, CHANGELOG, docs folder, comment share |
| Maintainability | 10% | HP | days since last push, commits in 90 days, contributors, releases, share of issues closed |
| Dependencies | 5% | Stamina | dependency count from the manifest, lockfile, license, share of up to 40 dependencies a major version behind on npm or PyPI |
| Community | 0% (5% for "Picking a library") | none | stars and forks, on a log scale |

There are three weight presets: Balanced, Picking a library and Hackathon judge. All thresholds are fixed bands, listed in `server/scoring.js`.

**Dropped as too heavy for this project:** SonarCloud and CodeQL, real test coverage and benchmarks. All of them need the code cloned, built or run. Dependency coupling is dropped too.

## API

- `GET /api/compare?a=owner/repo&b=owner/repo&preset=balanced`
- `GET /api/analyze?repo=owner/repo`
- `GET /api/config`: parameters and presets

## The fight

`public/game/` holds four modules:

- `battle.js`: a pure, seeded simulator. The same matchup always replays the same fight; Rematch changes the seed. HP comes from maintainability. Attack sets damage and crit chance. Defense soaks part of every hit. Speed decides who strikes first, dodges and extra attacks. Guard is the block chance. Special sets how fast the special meter fills (a double-damage move that can't be blocked). Stamina is how slowly the fighter tires. After 30 rounds the fight goes to a points decision.
- `commentary.js`: one line per event. Every blow that lands says **why**: one of the defender's located weak spots, weakest parameter first, such as "Security breached: Possible AWS access key in src/config.js at line 12" or "Messy code: 71 lines in src/flask/app.py at line 110 are copy-pasted in src/flask/sansio/app.py at line 62". A tag naming the parameter pops over the defender. Blocks, dodges and the rest quote the mover's strengths.
- `taunts.js`: trash talk in speech bubbles, built from the other repo's real weak spots ("Last push 2779 days ago? Wake up, it's fight night.", "markupsafe >=2.1.1? My grandma runs 3.0.4.") plus stock developer insults. No line repeats within a fight until the options run out.
- `arena.js`: canvas playback, HP and special meters, hit sparks, damage numbers, and Pause, Double speed, Skip and Rematch. It pauses when the tab is hidden and drops the motion under reduced-motion settings.
- `fighters.js`: **placeholder** stick fighters. To add real characters, replace this file and keep `drawFighter()` and the pose names (idle, windup, strike, hit, block, dodge, charge, ko, win).

## Build batches

1. **Done:** analyzer, scoring engine, API and compare page.
2. **Done:** the fight: stat-driven battle engine, commentary, arena and placeholder fighters.
3. **Done:** two players on one device (secret Strike, Guard or Special picks with A/S/D and J/K/L or buttons, resolved by `public/game/duel.js`), full screen (filling the browser window where real full screen is refused), a link that replays the exact fight (`&fight=N`), a downloadable 1200×630 result card, and the second round of parameters above (TODO markers, indentation, CI pass rate, kinds of tests, outdated dependencies, community, the Go rule).
4. The hard parts: online rooms across devices, phones as controllers joined by QR code (touch pad, plus tilt where the browser allows it), and an OSV lookup of known-vulnerable dependency versions.
5. On request: the real anime characters, swapped in through `fighters.js`.
